import { join } from "node:path";

import type { Sharp } from "sharp";

import { headYaw, TURNED_YAW_CHECK } from "@/lib/identity/review/camera-guides";
import type { Turn } from "@/lib/identity/review/liveness";
import type { IdFields } from "@/lib/identity/review/id-fields";
import type { PrintedLine } from "@/lib/identity/review/printed-lines";
import { readIdentityPrint } from "@/server/services/identity-ocr";
import { photoQuality, uprightScore, type PhotoQuality } from "@/lib/identity/review/face-score";

/**
 * Face comparison and ID reading on our own server, so results are waiting
 * when a reviewer opens the queue and no photo goes to another company.
 *
 * PRIVACY BOUNDARY: face descriptors exist only inside `analyseFaces`. Only
 * the distance between two of them leaves. Never return, log, or store one.
 */

const modules = join(process.cwd(), "node_modules");

type Point = { x: number; y: number };
type Raw = { data: Buffer; width: number; height: number };

async function load() {
  const [api, wasm] = await Promise.all([
    import("@vladmandic/face-api/dist/face-api.node-wasm.js"),
    import("@tensorflow/tfjs-backend-wasm"),
  ]);
  const faceapi = ((api as { default?: unknown }).default ?? api) as typeof import("@vladmandic/face-api");
  wasm.setWasmPaths(`${join(modules, "@tensorflow/tfjs-backend-wasm/dist")}/`);
  // One thread: serverless gives about one core, and worker threads there only add start-up time.
  wasm.setThreadsCount(1);
  const tf = faceapi.tf as unknown as {
    setBackend(n: string): Promise<boolean>;
    ready(): Promise<void>;
    tensor3d(d: Uint8Array, s: [number, number, number], t: "int32"): { dispose(): void };
  };
  await tf.setBackend("wasm");
  await tf.ready();
  const models = join(modules, "@vladmandic/face-api/model");
  await faceapi.nets.ssdMobilenetv1.loadFromDisk(models);
  await faceapi.nets.faceLandmark68Net.loadFromDisk(models);
  await faceapi.nets.faceRecognitionNet.loadFromDisk(models);
  return { faceapi, tf };
}

let engine: ReturnType<typeof load> | null = null;
function getEngine() {
  engine ??= load().catch((err) => {
    engine = null;
    throw err;
  });
  return engine;
}

// One analysis at a time per instance, so a burst doesn't multiply memory use.
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

async function open(photo: Buffer, rotation: number, edge: number): Promise<Sharp> {
  const { default: sharp } = await import("sharp");
  // Bounded: a tiny file can claim enormous dimensions.
  const upright = await sharp(photo, { limitInputPixels: 60_000_000 }).rotate().toBuffer();
  return sharp(upright).rotate(rotation).resize(edge, edge, { fit: "inside", withoutEnlargement: true }).removeAlpha();
}

async function pixels(photo: Buffer, rotation: number, edge: number): Promise<Raw> {
  const image = await open(photo, rotation, edge);
  const { data, info } = await image.toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const centre = (pts: Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

/** A 360×440 crop with the eyes level and in a fixed place. */
async function alignedCrop(src: Raw, left: Point, right: Point): Promise<Buffer> {
  const W = 360;
  const H = 440;
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const step = Math.max(1, Math.hypot(dx, dy)) / 130;
  const angle = Math.atan2(dy, dx);
  const cos = Math.cos(angle) * step;
  const sin = Math.sin(angle) * step;
  const cx = (left.x + right.x) / 2;
  const cy = (left.y + right.y) / 2;
  const out = Buffer.alloc(W * H * 3, 230);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x - W / 2;
      const v = y - H * 0.42;
      const sx = cx + u * cos - v * sin;
      const sy = cy + u * sin + v * cos;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= src.width - 1 || y0 >= src.height - 1) continue;
      const fx = sx - x0;
      const fy = sy - y0;
      const i = (y0 * src.width + x0) * 3;
      const below = i + src.width * 3;
      for (let c = 0; c < 3; c++) {
        out[(y * W + x) * 3 + c] =
          (src.data[i + c]! * (1 - fx) + src.data[i + 3 + c]! * fx) * (1 - fy) +
          (src.data[below + c]! * (1 - fx) + src.data[below + 3 + c]! * fx) * fy;
      }
    }
  }
  const { default: sharp } = await import("sharp");
  return sharp(out, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 88 }).toBuffer();
}

async function quality(photo: Buffer): Promise<PhotoQuality> {
  const image = await open(photo, 0, 640);
  const { data, info } = await image.greyscale().raw().toBuffer({ resolveWithObject: true });
  return photoQuality(data, info.width, info.height);
}

export type FaceAnalysis = {
  documentRotation: number;
  documentFaces: number;
  selfieFaces: number;
  distance: number | null;
  documentFace: Buffer | null;
  selfieFace: Buffer | null;
  documentQuality: PhotoQuality;
  selfieQuality: PhotoQuality;
  /** Live scans only: did each frame show the same person, turned the way they were asked? */
  turnsConfirmed: boolean | null;
};

export type TurnFrame = { photo: Buffer; turn: Turn };

/** The face search shared by the full analysis and the quick look during a scan, so both always agree. */
function faceTools({ faceapi, tf }: Awaited<ReturnType<typeof load>>) {
  const options = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.45 });

  const withTensor = async <T>(raw: Raw, job: (input: never) => Promise<T>): Promise<T> => {
    const tensor = tf.tensor3d(new Uint8Array(raw.data), [raw.height, raw.width, 3], "int32");
    try {
      return await job(tensor as never);
    } finally {
      tensor.dispose();
    }
  };

  const find = async (photo: Buffer, knownTurn?: number) => {
    let best = { rotation: 0, score: -1 };
    for (const rotation of knownTurn === undefined ? [0, 90, 270, 180] : [knownTurn]) {
      const found = await withTensor(await pixels(photo, rotation, 900), async (t) => {
        return await faceapi.detectSingleFace(t, options).withFaceLandmarks();
      });
      if (!found) continue;
      const score = uprightScore(
        found.detection.score,
        centre(found.landmarks.getLeftEye()),
        centre(found.landmarks.getRightEye()),
        centre(found.landmarks.getMouth())
      );
      if (score > best.score) best = { rotation, score };
      // Plainly upright: no need to try the other turns.
      if (best.score > 0.85) break;
    }
    if (best.score < 0) return null;

    const raw = await pixels(photo, best.rotation, 1600);
    const faces = await withTensor(raw, async (t) => {
      return await faceapi.detectAllFaces(t, options).withFaceLandmarks().withFaceDescriptors();
    });
    if (faces.length === 0) return null;
    const main = faces.reduce((a, b) => (b.detection.box.area > a.detection.box.area ? b : a));
    return {
      rotation: best.rotation,
      count: faces.filter((f) => f.detection.box.area > main.detection.box.area * 0.4).length,
      crop: await alignedCrop(raw, centre(main.landmarks.getLeftEye()), centre(main.landmarks.getRightEye())),
      descriptor: main.descriptor,
      yaw: headYaw(main.landmarks.positions[0]!, main.landmarks.positions[16]!, main.landmarks.positions[30]!),
    };
  };
  return { faceapi, options, withTensor, find };
}

/**
 * Whether the portrait on an ID can be found: the first, quick step of the
 * search the full analysis runs later. `rotation` is which way up the reader
 * found the print. Easier to satisfy than the full search, because it only
 * decides whether to ask someone to scan again. Nothing is kept.
 */
export function documentShowsFace(document: Buffer, rotation: number, minConfidence = 0.3): Promise<boolean> {
  return inTurn(async () => {
    const { withTensor, faceapi } = faceTools(await getEngine());
    const options = new faceapi.SsdMobilenetv1Options({ minConfidence });
    for (const turn of [rotation, ...[0, 90, 270, 180].filter((r) => r !== rotation)]) {
      const found = await withTensor(await pixels(document, turn, 900), async (t) => Boolean(await faceapi.detectSingleFace(t, options)));
      if (found) return true;
      // The print has already said which way is up; the other turns are only for when it can't.
      if (turn === rotation && rotation !== 0) break;
    }
    return false;
  });
}

/** Loads the face models ahead of the first look. */
export const warmFaces = () => getEngine().then(() => undefined);

export function analyseFaces(
  document: Buffer,
  selfie: Buffer,
  { documentTurn, turns = [] }: { documentTurn?: number; turns?: TurnFrame[] } = {}
): Promise<FaceAnalysis> {
  return inTurn(async () => {
    const { faceapi, tf } = await getEngine();
    const { options, withTensor, find } = faceTools({ faceapi, tf });

    const a = await find(document, documentTurn);
    const b = await find(selfie);

    let turnsConfirmed: boolean | null = null;
    if (turns.length > 0) {
      turnsConfirmed = b !== null;
      for (const { photo, turn } of turns) {
        if (!b || !turnsConfirmed) break;
        const face = await withTensor(await pixels(photo, 0, 900), async (t) => {
          return await faceapi.detectSingleFace(t, options).withFaceLandmarks().withFaceDescriptor();
        });
        const p = face?.landmarks.positions;
        const yaw = p ? headYaw(p[0]!, p[16]!, p[30]!) - b.yaw : 0;
        // A turned face always compares a little worse with a straight one.
        const samePerson = face ? faceapi.euclideanDistance(face.descriptor, b.descriptor) < 0.68 : false;
        turnsConfirmed = samePerson && (turn === "left" ? yaw > TURNED_YAW_CHECK : yaw < -TURNED_YAW_CHECK);
      }
    }

    return {
      turnsConfirmed,
      documentRotation: a?.rotation ?? 0,
      documentFaces: a?.count ?? 0,
      selfieFaces: b?.count ?? 0,
      distance: a && b ? faceapi.euclideanDistance(a.descriptor, b.descriptor) : null,
      documentFace: a?.crop ?? null,
      selfieFace: b?.crop ?? null,
      documentQuality: await quality(document),
      selfieQuality: await quality(selfie),
    };
  });
}

export type PrintedWord = { text: string; x0: number; y0: number; x1: number; y1: number };
export type DocumentReading = {
  text: string;
  rotation: number;
  fields: IdFields;
  /** Where each detail sits, as fractions of the upright picture. */
  words: PrintedWord[];
  number: PrintedWord | null;
  expires: PrintedWord | null;
};

/** Reads the print on an ID, whichever way up the photo is. Not queued with the face work: people are watching this one. */
export async function readDocument(document: Buffer): Promise<DocumentReading> {
  const photo = await pixels(document, 0, 2400);
  const { lines, rotation, fields } = await readIdentityPrint({ data: photo.data, width: photo.width, height: photo.height });

  const turned = rotation % 180 !== 0;
  const W = turned ? photo.height : photo.width;
  const H = turned ? photo.width : photo.height;
  const place = (l: PrintedLine): PrintedWord => {
    const { cx, cy, w, h, angle } = l.box;
    const x = ({ 0: cx, 90: photo.height - cy, 180: photo.width - cx, 270: cy } as Record<number, number>)[rotation]!;
    const y = ({ 0: cy, 90: cx, 180: photo.height - cy, 270: photo.width - cx } as Record<number, number>)[rotation]!;
    const a = angle + (rotation * Math.PI) / 180;
    const halfW = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
    const halfH = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * h) / 2;
    return { text: l.text, x0: (x - halfW) / W, x1: (x + halfW) / W, y0: (y - halfH) / H, y1: (y + halfH) / H };
  };
  return {
    text: lines.map((l) => l.text).join("\n"),
    rotation,
    fields,
    words: lines.map(place),
    number: fields.from.number ? place(fields.from.number) : null,
    expires: fields.from.expires ? place(fields.from.expires) : null,
  };
}
