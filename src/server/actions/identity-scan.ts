"use server";

import { auth } from "@/lib/auth";
import { findIssuingCountry } from "@/lib/identity/review/countries";
import { findDates, matchName, readPassportZone, suggestDocumentNumber, suggestExpiry } from "@/lib/identity/review/document-text";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { prisma } from "@/lib/db/prisma";
import { numberAppears } from "@/lib/identity/review/triage";
import { readDocument, type PrintedWord } from "@/server/services/identity-engine";

export type ScanBox = { field: "name" | "number" | "expires"; x: number; y: number; w: number; h: number };

export type ScannedDetails = { country: string | null; number: string | null; expires: string | null;
  /** How far the photo has to be turned to read upright. */
  rotation: number;
  /** Where each detail was found, as fractions of the upright picture. */
  boxes: ScanBox[];
  nameFound: boolean;
};

const MAX_BYTES = 4 * 1024 * 1024;
const NOTHING: ScannedDetails = { country: null, number: null, expires: null, rotation: 0, boxes: [], nameFound: false };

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

  const read = (text: string) => {
    const zone = readPassportZone(text);
    return {
      country: findIssuingCountry(text),
      number: suggestDocumentNumber(text, zone),
      expires: suggestExpiry(text, zone),
    };
  };
  // Upright text shows itself by containing the details or the person's name.
  const score = (text: string) => {
    const found = read(text);
    const details = Number(Boolean(found.number)) + Number(Boolean(found.expires));
    return details + ({ match: 1, partial: 0.5, none: 0 } as const)[matchName(name, text).result];
  };

  try {
    const { text, rotation, words } = await readDocument(Buffer.from(await photo.arrayBuffer()), 0, score);
    const found = read(text);
    return {
      ...found,
      rotation,
      nameFound: matchName(name, text).result === "match",
      boxes: locate(words, { name, number: found.number, expires: found.expires }),
    };
  } catch (err) {
    console.error("[identity-scan] could not read ID:", err instanceof Error ? err.message : "unknown error");
    return NOTHING;
  }
}

/** Finds the printed words behind each detail, to show the trainer what was read. */
function locate(words: PrintedWord[], want: { name: string; number: string | null; expires: string | null }): ScanBox[] {
  const around = (field: ScanBox["field"], hits: PrintedWord[]): ScanBox[] => {
    if (hits.length === 0) return [];
    const x = Math.min(...hits.map((w) => w.x0));
    const y = Math.min(...hits.map((w) => w.y0));
    return [{ field, x, y, w: Math.max(...hits.map((w) => w.x1)) - x, h: Math.max(...hits.map((w) => w.y1)) - y }];
  };
  const names = words.filter((w) => w.text.length > 1 && want.name.trim().split(/\s+/).some((n) => matchName(n, w.text).result === "match"));
  // Names repeat on some IDs; box only the first line they appear on.
  const line = names[0] ? names.filter((w) => Math.abs(w.y0 - names[0]!.y0) < 0.04) : [];
  return [
    ...around("name", line),
    ...around("number", words.filter((w) => want.number && numberAppears(want.number, w.text)).slice(0, 1)),
    ...around("expires", words.filter((w) => want.expires && findDates(w.text).includes(want.expires)).slice(0, 1)),
  ];
}
