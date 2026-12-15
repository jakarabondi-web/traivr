"use server";

import { auth } from "@/lib/auth";
import { matchName } from "@/lib/identity/review/document-text";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { prisma } from "@/lib/db/prisma";
import { readDocument, type PrintedWord } from "@/server/services/identity-engine";
import { warmReader } from "@/server/services/identity-ocr";

export type ScanBox = { field: "name" | "number" | "expires"; x: number; y: number; w: number; h: number };

export type ScannedDetails = { country: string | null; number: string | null; expires: string | null;
  /** How far the photo has to be turned to read upright. */
  rotation: number;
  /** Where each detail was found, as fractions of the upright picture. */
  boxes: ScanBox[];
  nameFound: boolean;
  /** A kind of ID that prints no expiry date. */
  noExpiry: boolean;
  /** Two or three possible numbers, when the card's labels couldn't be read. */
  numberChoices: string[];
};

const MAX_BYTES = 4 * 1024 * 1024;
const NOTHING: ScannedDetails = { country: null, number: null, expires: null, rotation: 0, boxes: [], nameFound: false, noExpiry: false, numberChoices: [] };

/**
 * Reads an ID photo to fill in the form. Nothing is stored or logged: the
 * trainer checks the result, and only what they submit is kept. Anything not
 * read with confidence comes back empty for them to type.
 */
export async function scanIdentityDocument(formData: FormData): Promise<ScannedDetails> {
  const session = await auth();
  if (!session?.user) return NOTHING;
  const photo = formData.get("document");
  if (!(photo instanceof File) || photo.size === 0 || photo.size > MAX_BYTES) return NOTHING;

  const limited = await checkRateLimit({ bucket: "identity-scan", id: session.user.id, limit: 20, windowMs: 3_600_000 });
  if (!limited.ok) return NOTHING;

  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { firstName: true, lastName: true } });
  const name = `${user?.firstName ?? ""} ${user?.lastName ?? ""}`;

  try {
    const { text, rotation, words, fields, number, expires } = await readDocument(Buffer.from(await photo.arrayBuffer()));
    return {
      country: fields.country,
      number: fields.number,
      expires: fields.expires,
      noExpiry: fields.noExpiry,
      numberChoices: fields.numberChoices,
      rotation,
      nameFound: matchName(name, text).result === "match",
      boxes: [...nameBox(words, name), ...box("number", number), ...box("expires", expires)],
    };
  } catch (err) {
    console.error("[identity-scan] could not read ID:", err instanceof Error ? err.message : "unknown error");
    return NOTHING;
  }
}

/** Starts the reader while the trainer is still lining up their ID, so the first scan isn't the slow one. */
export async function prepareScanner(): Promise<void> {
  const session = await auth();
  if (!session?.user) return;
  await warmReader().catch((err) => console.error("[identity-scan] reader didn't start:", err instanceof Error ? err.message : err));
}

const box = (field: ScanBox["field"], at: PrintedWord | null): ScanBox[] => (at ? [{ field, x: at.x0, y: at.y0, w: at.x1 - at.x0, h: at.y1 - at.y0 }] : []);

/** The line, or neighbouring lines, showing the person's name. */
function nameBox(lines: PrintedWord[], name: string): ScanBox[] {
  const parts = name.trim().split(/\s+/);
  const hits = lines.filter((l) => parts.some((n) => n.length > 1 && matchName(n, l.text).result === "match")).sort((a, b) => a.y0 - b.y0);
  const first = hits[0];
  if (!first) return [];
  // Surname and given names often sit one under the other.
  const block = hits.filter((l) => l.y0 - first.y1 < (first.y1 - first.y0) * 4 && Math.abs(l.x0 - first.x0) < 0.2).slice(0, 3);
  const x0 = Math.min(...block.map((l) => l.x0));
  const y0 = Math.min(...block.map((l) => l.y0));
  return box("name", { text: "", x0, y0, x1: Math.max(...block.map((l) => l.x1)), y1: Math.max(...block.map((l) => l.y1)) });
}
