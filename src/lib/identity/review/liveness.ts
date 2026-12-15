import { createHmac } from "node:crypto";

export type Turn = "left" | "right";

/**
 * The head turns asked for in a live scan, in an order the trainer can't know
 * beforehand. Derived, not stored, so the server can check the answer without
 * trusting the browser. A deterrent, not certified liveness detection.
 */
export function livenessTurns(userId: string, priorAttempts: number): Turn[] {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set.");
  const bit = createHmac("sha256", secret).update(`liveness:${userId}:${priorAttempts}`).digest()[0]! & 1;
  return bit ? ["left", "right"] : ["right", "left"];
}
