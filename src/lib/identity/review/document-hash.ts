import { createHmac } from "node:crypto";

/** Same ID typed two ways ("a-123 45", "A12345") must give the same hash. */
export function normaliseDocumentNumber(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Keyed so a leaked database doesn't reveal ID numbers: they are short enough
 * to guess through an unkeyed hash. Rotating AUTH_SECRET resets matching.
 */
export function documentNumberHash(country: string, number: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set.");
  return createHmac("sha256", secret)
    .update(`id-document:${country.trim().toUpperCase()}:${normaliseDocumentNumber(number)}`)
    .digest("hex");
}
