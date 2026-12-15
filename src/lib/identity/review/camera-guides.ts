/** Geometry and image tests behind the live scanner. Pure, so they can be tested without a camera. */

type Point = { x: number; y: number };

/**
 * How far a head is turned, from jaw edges and nose tip (68-point landmarks
 * 0, 16 and 30), in an unmirrored image: about 0 facing the camera, positive
 * when the person turns to their own left.
 */
export function headYaw(jawRight: Point, jawLeft: Point, nose: Point): number {
  const width = jawLeft.x - jawRight.x;
  return width > 1 ? (nose.x - (jawRight.x + jawLeft.x) / 2) / width : 0;
}

export const FACING_YAW = 0.07;
/**
 * Change from the person's own straight-ahead reading that counts as a turn,
 * roughly 15 degrees. Measured against themselves because few faces, and few
 * phone angles, read exactly 0 when looking ahead.
 */
export const TURNED_YAW = 0.12;
/** The server allows a little more slack than the scanner asked for. */
export const TURNED_YAW_CHECK = 0.07;

export type FaceHint = "none" | "many" | "closer" | "back" | "centre" | "straight" | "dark" | "ok";

/** What to tell someone lining up their face. Sizes are fractions of the visible frame. */
export function faceHint(f: {
  faces: number;
  centre: Point;
  width: number;
  yaw: number;
  brightness: number;
}): FaceHint {
  if (f.faces === 0) return f.brightness < 45 ? "dark" : "none";
  if (f.faces > 1) return "many";
  if (f.width < 0.28) return "closer";
  if (f.width > 0.66) return "back";
  if (Math.abs(f.centre.x - 0.5) > 0.12 || Math.abs(f.centre.y - 0.5) > 0.16) return "centre";
  if (f.brightness < 45) return "dark";
  return Math.abs(f.yaw) > FACING_YAW ? "straight" : "ok";
}

/**
 * How many of the frame's four sides have a straight card edge along them.
 * `grey` is the picture inside and just around the on-screen frame, which sits
 * `inset` (a fraction) in from each side.
 */
export function cardSides(grey: Uint8ClampedArray | Uint8Array, w: number, h: number, inset: number): number {
  const band = 0.07;
  const rowEdge = (y: number) => {
    let sum = 0;
    let n = 0;
    for (let x = Math.round(w * (inset + 0.1)); x < w * (0.9 - inset); x += 2, n++) sum += grey[(y + 2) * w + x]! - grey[(y - 2) * w + x]!;
    return Math.abs(sum / n);
  };
  const colEdge = (x: number) => {
    let sum = 0;
    let n = 0;
    for (let y = Math.round(h * (inset + 0.1)); y < h * (0.9 - inset); y += 2, n++) sum += grey[y * w + x + 2]! - grey[y * w + x - 2]!;
    return Math.abs(sum / n);
  };
  // A card edge is one long step in brightness all in the same direction,
  // which ordinary clutter averages away.
  const strongest = (edge: (i: number) => number, size: number, at: number) => {
    let best = 0;
    for (let i = Math.max(2, Math.round(size * (at - band))); i <= Math.min(size - 3, size * (at + band)); i++) best = Math.max(best, edge(i));
    return best;
  };
  return [
    strongest(rowEdge, h, inset),
    strongest(rowEdge, h, 1 - inset),
    strongest(colEdge, w, inset),
    strongest(colEdge, w, 1 - inset),
  ].filter((e) => e > 14).length;
}

/** Average change between two small frames: near 0 when the camera is still. */
export function movement(a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 255;
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i]! - b[i]!);
  return sum / Math.ceil(a.length / 4);
}

/** Share of the picture that is blown out: a reflection across the card. */
export function glare(grey: Uint8ClampedArray | Uint8Array): number {
  let n = 0;
  for (const v of grey) if (v > 250) n++;
  return n / Math.max(1, grey.length);
}
