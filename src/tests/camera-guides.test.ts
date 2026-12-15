import { describe, expect, it } from "vitest";

import { cardSides, faceHint, glare, headYaw, movement } from "@/lib/identity/review/camera-guides";
import { livenessTurns } from "@/lib/identity/review/liveness";

process.env.AUTH_SECRET ??= "test-only-secret";

function scene(w: number, h: number, card: [number, number, number, number] | null) {
  const g = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = card && x >= card[0] && y >= card[1] && x < card[2] && y < card[3];
      g[y * w + x] = (inside ? 200 : 80) + ((x * 7 + y * 13) % 9);
    }
  return g;
}

describe("card in frame", () => {
  it("finds all four sides when the card fills the frame", () => {
    expect(cardSides(scene(320, 200, [22, 14, 298, 186]), 320, 200, 0.07)).toBe(4);
  });
  it("finds nothing on an empty table, or when the card is far too small", () => {
    expect(cardSides(scene(320, 200, null), 320, 200, 0.07)).toBe(0);
    expect(cardSides(scene(320, 200, [120, 70, 200, 130]), 320, 200, 0.07)).toBe(0);
  });
});

describe("face guidance", () => {
  const good = { faces: 1, centre: { x: 0.5, y: 0.45 }, width: 0.45, yaw: 0, brightness: 120 };
  it("gives one instruction at a time", () => {
    expect(faceHint(good)).toBe("ok");
    expect(faceHint({ ...good, faces: 0 })).toBe("none");
    expect(faceHint({ ...good, faces: 2 })).toBe("many");
    expect(faceHint({ ...good, width: 0.2 })).toBe("closer");
    expect(faceHint({ ...good, width: 0.8 })).toBe("back");
    expect(faceHint({ ...good, centre: { x: 0.8, y: 0.45 } })).toBe("centre");
    expect(faceHint({ ...good, yaw: 0.2 })).toBe("straight");
  });
  it("reads a turn to the person's own left as positive", () => {
    expect(headYaw({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 70, y: 0 })).toBeCloseTo(0.2);
  });
});

describe("picture checks", () => {
  it("measures stillness and glare", () => {
    const a = scene(40, 40, null);
    expect(movement(a, a)).toBe(0);
    expect(movement(a, scene(40, 40, [0, 0, 40, 40]))).toBeGreaterThan(100);
    expect(glare(new Uint8ClampedArray(100).fill(255))).toBe(1);
  });
});

describe("livenessTurns", () => {
  it("asks for both turns in an order that varies but can be checked", () => {
    const orders = new Set(Array.from({ length: 30 }, (_, i) => livenessTurns("u", i).join()));
    expect([...orders].sort()).toEqual(["left,right", "right,left"]);
    expect(livenessTurns("u", 3)).toEqual(livenessTurns("u", 3));
  });
});
