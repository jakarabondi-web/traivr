/**
 * Turns the distance between two face descriptors into advice. 0.6 is the
 * published operating point for this model; the band around it is "unclear"
 * on purpose. The model is known to be less reliable for some groups,
 * including darker skin, and for old or low-quality ID portraits, so this
 * never approves or rejects anyone.
 */
export type FaceAdvice = "alike" | "unclear" | "different";

export function faceAdvice(distance: number): FaceAdvice {
  if (distance < 0.5) return "alike";
  return distance <= 0.64 ? "unclear" : "different";
}

export type PhotoQuality = { blurry: boolean; dark: boolean; bright: boolean };

/** Sharpness is the variance of the Laplacian over a ~640px greyscale copy. */
export function photoQuality(grey: Uint8Array | Uint8ClampedArray, width: number, height: number): PhotoQuality {
  let sum = 0;
  let squares = 0;
  let light = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = 4 * grey[i]! - grey[i - 1]! - grey[i + 1]! - grey[i - width]! - grey[i + width]!;
      sum += lap;
      squares += lap * lap;
      light += grey[i]!;
      n++;
    }
  }
  if (n === 0) return { blurry: true, dark: false, bright: false };
  const variance = squares / n - (sum / n) ** 2;
  const mean = light / n;
  return { blurry: variance < 35, dark: mean < 45, bright: mean > 235 };
}

type Point = { x: number; y: number };

/**
 * How likely a detected face is the right way up. On an upright face the mouth
 * sits about 1.1 eye-widths below the eyes; landmarks forced onto a turned
 * face come out squashed or inverted.
 */
export function uprightScore(confidence: number, left: Point, right: Point, mouth: Point): number {
  const gap = Math.hypot(right.x - left.x, right.y - left.y) || 1;
  const drop = (mouth.y - (left.y + right.y) / 2) / gap;
  return Math.max(0, confidence - Math.abs(drop - 1.1));
}
