import { createHmac } from "node:crypto";

/**
 * Short code a trainer writes on paper and holds in their selfie. It ties the
 * photo to this account and attempt, so a picture lifted from elsewhere
 * doesn't pass. A human check, not certified liveness detection.
 *
 * `priorAttempts` is the attempt count before the submission being made.
 */
export function selfieCode(userId: string, priorAttempts: number): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set.");
  const n = createHmac("sha256", secret).update(`selfie:${userId}:${priorAttempts}`).digest().readUInt32BE(0);
  return String(n % 1_000_000).padStart(6, "0");
}
