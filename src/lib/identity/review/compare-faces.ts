import { photoQuality, uprightScore, type PhotoQuality } from "./face-score";

/**
 * Face comparison, run entirely in the reviewer's browser with models served
 * from this site. The numeric face descriptors exist only inside
 * `compareFaces` and are discarded when it returns: only the distance between
 * them leaves. Do not return, log, or store a descriptor — see SECURITY.md.
 */

export type FaceComparison = {
  documentRotation: number;
  documentFaces: number;
  selfieFaces: number;
  distance: number | null;
  /** Same-size crops with the eyes in the same place, for the compare tools. */
  documentFace: string | null;
  selfieFace: string | null;
  documentQuality: PhotoQuality;
  selfieQuality: PhotoQuality;
};

export async function loadPhoto(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

export function drawRotated(img: HTMLImageElement, degrees: number, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const turned = degrees % 180 !== 0;
  const canvas = document.createElement("canvas");
  canvas.width = turned ? h : w;
  canvas.height = turned ? w : h;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return canvas;
}

export function measureQuality(img: HTMLImageElement): PhotoQuality {
  const canvas = drawRotated(img, 0, 640);
  const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Uint8ClampedArray(width * height);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114;
  }
  return photoQuality(grey, width, height);
}

type Point = { x: number; y: number };
const centre = (pts: Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

function alignedCrop(source: HTMLCanvasElement, left: Point, right: Point): string {
  const W = 360;
  const H = 440;
  const eyeGap = 130;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const scale = eyeGap / Math.max(1, Math.hypot(right.x - left.x, right.y - left.y));
  ctx.imageSmoothingQuality = "high";
  ctx.translate(W / 2, H * 0.42);
  ctx.rotate(-Math.atan2(right.y - left.y, right.x - left.x));
  ctx.scale(scale, scale);
  ctx.translate(-(left.x + right.x) / 2, -(left.y + right.y) / 2);
  ctx.drawImage(source, 0, 0);
  return canvas.toDataURL("image/jpeg", 0.9);
}

let ready: Promise<typeof import("@vladmandic/face-api")> | null = null;

function engine() {
  ready ??= (async () => {
    const api = await import("@vladmandic/face-api");
    const tf = api.tf as unknown as { setBackend(n: string): Promise<boolean>; ready(): Promise<void> };
    if (!(await tf.setBackend("webgl").catch(() => false))) await tf.setBackend("cpu");
    await tf.ready();
    const base = "/vendor/identity/faces";
    await Promise.all([
      api.nets.ssdMobilenetv1.loadFromUri(base),
      api.nets.faceLandmark68Net.loadFromUri(base),
      api.nets.faceRecognitionNet.loadFromUri(base),
    ]);
    return api;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/** `documentTurn` overrides the guess once the ID's text has shown which way is up. */
export async function compareFaces(
  doc: HTMLImageElement,
  selfie: HTMLImageElement,
  documentTurn?: number
): Promise<FaceComparison> {
  const api = await engine();
  const options = new api.SsdMobilenetv1Options({ minConfidence: 0.45 });

  // The detector accepts sideways and upside-down faces, sometimes more
  // confidently than upright ones, and a wrong turn makes one person look like
  // two. So each turn is judged on confidence and on facial proportions.
  const find = async (img: HTMLImageElement, knownTurn?: number) => {
    let best = { rotation: 0, score: -1 };
    for (const rotation of knownTurn === undefined ? [0, 90, 180, 270] : [knownTurn]) {
      const found = await api.detectSingleFace(drawRotated(img, rotation, 900), options).withFaceLandmarks();
      if (!found) continue;
      const score = uprightScore(
        found.detection.score,
        centre(found.landmarks.getLeftEye()),
        centre(found.landmarks.getRightEye()),
        centre(found.landmarks.getMouth())
      );
      if (score > best.score) best = { rotation, score };
    }
    if (best.score < 0) return null;

    const canvas = drawRotated(img, best.rotation, 1600);
    const faces = await api.detectAllFaces(canvas, options).withFaceLandmarks().withFaceDescriptors();
    if (faces.length === 0) return null;
    // The main portrait; many IDs repeat it as a small ghost image.
    const main = faces.reduce((a, b) => (b.detection.box.area > a.detection.box.area ? b : a));
    const crop = alignedCrop(canvas, centre(main.landmarks.getLeftEye()), centre(main.landmarks.getRightEye()));
    const sizeable = faces.filter((f) => f.detection.box.area > main.detection.box.area * 0.4).length;
    return { rotation: best.rotation, count: sizeable, crop, descriptor: main.descriptor };
  };

  const a = await find(doc, documentTurn);
  const b = await find(selfie);

  return {
    documentRotation: a?.rotation ?? 0,
    documentFaces: a?.count ?? 0,
    selfieFaces: b?.count ?? 0,
    distance: a && b ? api.euclideanDistance(a.descriptor, b.descriptor) : null,
    documentFace: a?.crop ?? null,
    selfieFace: b?.crop ?? null,
    documentQuality: measureQuality(doc),
    selfieQuality: measureQuality(selfie),
  };
}

/**
 * Reads the text on the ID, on this device. Starts from the turn the face
 * suggested and tries the others until `score` reaches 2 (the whole name was found), since
 * upright text is the surest sign of which way up an ID is.
 */
export async function readDocumentText(
  doc: HTMLImageElement,
  firstTurn: number,
  score: (text: string) => number
): Promise<{ text: string; rotation: number }> {
  const { createWorker } = await import("tesseract.js");
  const base = `${window.location.origin}/vendor/identity/text`;
  const worker = await createWorker("eng", 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    workerBlobURL: false,
  });
  try {
    let best = { text: "", rotation: firstTurn, score: -1 };
    for (const step of [0, 90, 270, 180]) {
      const rotation = (firstTurn + step) % 360;
      const { data } = await worker.recognize(drawRotated(doc, rotation, 2000));
      const s = score(data.text);
      if (s > best.score) best = { text: data.text, rotation, score: s };
      if (best.score >= 2) break;
    }
    return { text: best.text, rotation: best.rotation };
  } finally {
    await worker.terminate();
  }
}
