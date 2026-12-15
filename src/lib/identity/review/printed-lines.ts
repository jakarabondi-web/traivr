/** A tilted box: centre, size along and across the text, and its angle. */
export type Box = { cx: number; cy: number; w: number; h: number; angle: number };

/** One line of print. x and y are its centre once the page is level. */
export type PrintedLine = { text: string; confidence: number; x: number; y: number; w: number; h: number; box: Box };

/** Smallest box around a set of points, long side along the text. */
export function minAreaBox(points: Array<[number, number]>): Box {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = [...half(pts), ...half(pts.reverse())];
  let best: Box = { cx: 0, cy: 0, w: 0, h: 0, angle: 0 };
  let area = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of hull) {
      const u = x * c + y * s;
      const v = -x * s + y * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    if ((u1 - u0) * (v1 - v0) >= area) continue;
    area = (u1 - u0) * (v1 - v0);
    const u = (u0 + u1) / 2;
    const v = (v0 + v1) / 2;
    best = { cx: u * c - v * s, cy: u * s + v * c, w: u1 - u0, h: v1 - v0, angle };
  }
  if (best.h > best.w) best = { ...best, w: best.h, h: best.w, angle: best.angle + Math.PI / 2 };
  // Keep it pointing right (or straight down), never left.
  while (best.angle > Math.PI / 2 + 0.2) best.angle -= Math.PI;
  while (best.angle <= -Math.PI / 2 + 0.2) best.angle += Math.PI;
  return best;
}
