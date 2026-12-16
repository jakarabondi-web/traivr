import { createHash } from "node:crypto";

import { decryptField, encryptField } from "@/lib/security/field-encryption";

/**
 * Two short-lived sealed notes used by the ID scan. Both are encrypted and
 * tamper-proof, so neither the phone link nor the browser can alter them.
 */

const toUrl = (s: string) => Buffer.from(s).toString("base64url");
const fromUrl = (s: string) => Buffer.from(s, "base64url").toString();

function open<T>(sealed: string, purpose: string, now: number): T | null {
  try {
    const { p, e, v } = JSON.parse(decryptField(fromUrl(sealed))) as { p: string; e: number; v: T };
    return p === purpose && e > now ? v : null;
  } catch {
    return null;
  }
}
const seal = (purpose: string, value: unknown, minutes: number, now: number) =>
  toUrl(encryptField(JSON.stringify({ p: purpose, e: now + minutes * 60_000, v: value })));

export const HANDOFF_MINUTES = 15;

/**
 * The code a computer shows so a phone can carry on without signing in. It
 * opens the ID scan for one account and nothing else, and stops working once
 * photos are sent (`attempts` moves on) or after 15 minutes.
 */
export type Handoff = { userId: string; attempts: number };
export const sealHandoff = (h: Handoff, now = Date.now()) => seal("phone", h, HANDOFF_MINUTES, now);
export const openHandoff = (token: string, now = Date.now()) => open<Handoff>(token, "phone", now);

/**
 * What our server read from one exact photo. The browser holds it, unreadable,
 * until everything is sent, so details come from the server and never from
 * the page.
 */
export type ReadingNote = {
  userId: string;
  photo: string;
  country: string | null;
  number: string | null;
  expires: string | null;
  noExpiry: boolean;
  kind: string | null;
  /** Which way up the print was, in degrees. */
  turn?: number;
};
export const photoPrint = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export const sealReading = (r: ReadingNote, now = Date.now()) => seal("reading", r, 120, now);
export const openReading = (token: string, now = Date.now()) => open<ReadingNote>(token, "reading", now);
