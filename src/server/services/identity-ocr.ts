import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { InferenceSession } from "onnxruntime-web";

import { readFields, type IdFields } from "@/lib/identity/review/id-fields";
import { minAreaBox, type Box, type PrintedLine } from "@/lib/identity/review/printed-lines";

/**
 * Reads the print on an ID photo, on our own server: one small model finds
 * the lines of text, another reads each line (PP-OCRv5 mobile, in
 * models/ocr). Built for photos of objects, so tilt, shadow and patterned
 * backgrounds matter far less than to a reader made for scanned pages.
 */

type Raw = { data: Uint8Array; width: number; height: number };
type Ort = typeof import("onnxruntime-web");

const models = join(process.cwd(), "models/ocr");

async function load() {
  const files = ["PP-OCRv5_mobile_det_infer.onnx", "en_PP-OCRv5_mobile_rec_infer.onnx"];
  const [finderModel, readerModel] = await Promise.all(files.map(async (f) => new Uint8Array(await readFile(join(models, f)))));
  // The first entry is the model's "no letter" and the last is a space.
  const letters = (await readFile(join(models, "ppocrv5_en_dict.txt"), "utf8")).replace(/\r/g, "").split("\n");
  letters[letters.length - 1] = " ";

  const start = async (ort: Ort, provider: string) => {
    const options = { executionProviders: [provider], graphOptimizationLevel: "all", intraOpNumThreads: 1, interOpNumThreads: 1 } as const;
    return {
      ort,
      letters,
      finder: await ort.InferenceSession.create(finderModel!, options),
      reader: await ort.InferenceSession.create(readerModel!, options),
    };
  };
  try {
    return await start((await import("onnxruntime-node")) as unknown as Ort, "cpu");
  } catch (err) {
    // About three times slower, but runs on any machine.
    console.error("[identity-ocr] native engine unavailable, using the portable one:", err instanceof Error ? err.message : err);
    const ort = (await import("onnxruntime-web")) as Ort;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = pathToFileURL(join(process.cwd(), "node_modules/onnxruntime-web/dist")).href + "/";
    return await start(ort, "wasm");
  }
}

let engine: ReturnType<typeof load> | null = null;

/** Loads the models once per server instance. Call early so the first ID doesn't wait for it. */
export function warmReader(): ReturnType<typeof load> {
  engine ??= load().catch((err) => {
    engine = null;
    throw err;
  });
  return engine;
}

const run = async (session: InferenceSession, input: InstanceType<Ort["Tensor"]>) => {
  const out = await session.run({ [session.inputNames[0]!]: input });
  return out[session.outputNames[0]!]!;
};

/** Bilinear sample of one picture into a float tensor, blue first, as the models were trained. */
function sample(src: Raw, w: number, h: number, at: (x: number, y: number) => [number, number], mean: number[], std: number[], out: Float32Array, offset = 0, stride = w) {
  const { data, width, height } = src;
  const plane = out.length / 3;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [sx, sy] = at(x + 0.5, y + 0.5);
      const fx = Math.min(width - 1.001, Math.max(0, sx - 0.5));
      const fy = Math.min(height - 1.001, Math.max(0, sy - 0.5));
      const x0 = fx | 0;
      const y0 = fy | 0;
      const ax = fx - x0;
      const ay = fy - y0;
      const i = (y0 * width + x0) * 3;
      const j = i + width * 3;
      for (let c = 0; c < 3; c++) {
        const s = 2 - c;
        const v = (data[i + s]! * (1 - ax) + data[i + 3 + s]! * ax) * (1 - ay) + (data[j + s]! * (1 - ax) + data[j + 3 + s]! * ax) * ay;
        out[c * plane + offset + y * stride + x] = (v / 255 - mean[c]!) / std[c]!;
      }
    }
  }
}

/** Where the lines of text are, as tilted boxes in picture pixels. */
async function findLines(photo: Raw, edge: number): Promise<Box[]> {
  const { ort, finder } = await warmReader();
  // Enlarged at most twice: small print is found better, but detail can't be invented.
  const scale = Math.min(2, edge / Math.max(photo.width, photo.height));
  const w = Math.max(32, Math.round((photo.width * scale) / 32) * 32);
  const h = Math.max(32, Math.round((photo.height * scale) / 32) * 32);
  const input = new Float32Array(3 * w * h);
  const kx = photo.width / w;
  const ky = photo.height / h;
  sample(photo, w, h, (x, y) => [x * kx, y * ky], [0.485, 0.456, 0.406], [0.229, 0.224, 0.225], input);
  const heat = (await run(finder, new ort.Tensor("float32", input, [1, 3, h, w]))).data as Float32Array;

  const boxes: Box[] = [];
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let start = 0; start < heat.length; start++) {
    if (seen[start] || heat[start]! <= 0.3) continue;
    let total = 0;
    const blob: Array<[number, number]> = [];
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      total += heat[p]!;
      const x = p % w;
      const y = (p / w) | 0;
      // Edges are enough to outline it.
      if (x === 0 || x === w - 1 || heat[p - 1]! <= 0.3 || heat[p + 1]! <= 0.3) blob.push([x, y], [x + 1, y + 1], [x + 1, y], [x, y + 1]);
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q >= 0 && q < heat.length && !seen[q] && heat[q]! > 0.3) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (blob.length < 16) continue;
    const box = minAreaBox(blob);
    if (box.h < 3 || box.w < 4) continue;
    const filled = total / (box.w * box.h);
    if (filled < 0.4) continue;
    // The model marks the core of each line; grow it back to the full height.
    const grow = (box.w * box.h * 1.7) / (2 * (box.w + box.h));
    boxes.push({ cx: box.cx * kx, cy: box.cy * ky, w: (box.w + 2 * grow) * kx, h: (box.h + 2 * grow) * ky, angle: box.angle });
  }
  return boxes;
}

const TALL = 48;

async function readLine(photo: Raw, box: Box, turn: number): Promise<{ text: string; confidence: number }> {
  const { ort, reader, letters } = await warmReader();
  const w = Math.min(1600, Math.max(16, Math.round((box.w / box.h) * TALL)));
  const padded = Math.max(96, Math.ceil(w / 32) * 32);
  const input = new Float32Array(3 * TALL * padded);
  const cos = Math.cos(box.angle + turn);
  const sin = Math.sin(box.angle + turn);
  const k = box.h / TALL;
  const kx = box.w / w;
  sample(
    photo, w, TALL,
    (x, y) => {
      const u = (x - w / 2) * kx;
      const v = (y - TALL / 2) * k;
      return [box.cx + u * cos - v * sin, box.cy + u * sin + v * cos];
    },
    [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], input, 0, padded
  );
  const out = await run(reader, new ort.Tensor("float32", input, [1, 3, TALL, padded]));
  const p = out.data as Float32Array;
  const [, steps, classes] = out.dims as [number, number, number];
  let text = "";
  let sum = 0;
  let count = 0;
  let before = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    for (let c = 1; c < classes; c++) if (p[t * classes + c]! > p[t * classes + best]!) best = c;
    if (best !== 0 && best !== before) {
      text += letters[best] ?? "";
      sum += p[t * classes + best]!;
      count++;
    }
    before = best;
  }
  return { text: text.trim(), confidence: count ? sum / count : 0 };
}

export type PageReading = { lines: PrintedLine[]; /** Degrees clockwise the photo must be turned to read upright. */ rotation: number };

/** Every line of print, in upright reading order. */
export async function readPage(photo: Raw, edge = 1152): Promise<PageReading> {
  const boxes = await findLines(photo, edge);
  if (boxes.length === 0) return { lines: [], rotation: 0 };

  // Boxes come with their long side along the text, so the photo is either
  // the right way up or upside down along that line. Try a few both ways.
  const longest = [...boxes].sort((a, b) => b.w / b.h - a.w / a.h || b.w - a.w).slice(0, 4);
  let forward = 0;
  let flipped = 0;
  const known = new Map<Box, { text: string; confidence: number }>();
  for (const b of longest) {
    known.set(b, await readLine(photo, b, 0));
    forward += known.get(b)!.confidence;
    flipped += (await readLine(photo, b, Math.PI)).confidence;
  }
  const turn = flipped > forward ? Math.PI : 0;

  const weight = boxes.reduce((s, b) => s + b.w, 0);
  // Average direction of the text, weighted by length.
  const dx = boxes.reduce((s, b) => s + Math.cos(b.angle) * b.w, 0) / weight;
  const dy = boxes.reduce((s, b) => s + Math.sin(b.angle) * b.w, 0) / weight;
  const tilt = Math.atan2(dy, dx) + turn;
  const rotation = ((Math.round((-tilt * 180) / Math.PI / 90) * 90) % 360 + 360) % 360;

  const lines: PrintedLine[] = [];
  const cos = Math.cos(-tilt);
  const sin = Math.sin(-tilt);
  for (const b of boxes) {
    const { text, confidence } = (turn === 0 && known.get(b)) || (await readLine(photo, b, turn));
    if (confidence < 0.5 || !/[A-Z0-9]/i.test(text)) continue;
    lines.push({ text, confidence, x: b.cx * cos - b.cy * sin, y: b.cx * sin + b.cy * cos, w: b.w, h: b.h, box: b });
  }
  lines.sort((a, b) => a.y - b.y || a.x - b.x);
  return { lines, rotation };
}

function crop(photo: Raw, x: number, y: number, w: number, h: number): Raw {
  const data = new Uint8Array(w * h * 3);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * photo.width + x) * 3;
    data.set(photo.data.subarray(from, from + w * 3), row * w * 3);
  }
  return { data, width: w, height: h };
}

/** The part of the photo holding most of the print, for a card that is small in the picture. */
function printArea(photo: Raw, lines: PrintedLine[]): { x: number; y: number; w: number; h: number } | null {
  if (lines.length < 2) return null;
  const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
  const mx = middle(lines.map((l) => l.box.cx));
  const my = middle(lines.map((l) => l.box.cy));
  const spread = Math.max(middle(lines.map((l) => Math.hypot(l.box.cx - mx, l.box.cy - my))), photo.width * 0.08);
  const near = lines.filter((l) => Math.hypot(l.box.cx - mx, l.box.cy - my) < spread * 3);
  const pad = spread * 0.9;
  const x0 = Math.max(0, Math.floor(Math.min(...near.map((l) => l.box.cx - l.box.w / 2)) - pad));
  const x1 = Math.min(photo.width, Math.ceil(Math.max(...near.map((l) => l.box.cx + l.box.w / 2)) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(...near.map((l) => l.box.cy - l.box.h)) - pad));
  const y1 = Math.min(photo.height, Math.ceil(Math.max(...near.map((l) => l.box.cy + l.box.h)) + pad));
  const area = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  return area.w * area.h < photo.width * photo.height * 0.8 ? area : null;
}

const score = (f: IdFields) => Number(Boolean(f.number)) * 2 + Number(Boolean(f.expires) || f.noExpiry) * 2 + Number(Boolean(f.country));

/** Reads an ID photo and picks out its details, looking closer if the first look leaves something out. */
export async function readIdentityPrint(photo: Raw): Promise<PageReading & { fields: IdFields }> {
  const first = await readPage(photo);
  const fields = readFields(first.lines);
  if (score(fields) === 5) return { ...first, fields };
  const area = printArea(photo, first.lines);
  if (!area) return { ...first, fields };

  const closer = await readPage(crop(photo, area.x, area.y, area.w, area.h), 1280);
  const lines = closer.lines.map((l) => ({ ...l, box: { ...l.box, cx: l.box.cx + area.x, cy: l.box.cy + area.y } }));
  const again = readFields(lines);
  const [best, other] = score(again) >= score(fields) ? [again, fields] : [fields, again];
  return {
    lines: best === again ? lines : first.lines,
    rotation: best === again ? closer.rotation : first.rotation,
    fields: {
      country: best.country ?? other.country,
      number: best.number ?? other.number,
      numberChoices: best.number || other.number ? [] : best.numberChoices.length ? best.numberChoices : other.numberChoices,
      expires: best.expires ?? other.expires,
      noExpiry: best.noExpiry || (other.noExpiry && !best.expires),
      from: { number: best.from.number, expires: best.from.expires },
    },
  };
}
