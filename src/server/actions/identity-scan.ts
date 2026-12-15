"use server";

import { auth } from "@/lib/auth";
import { findIssuingCountry } from "@/lib/identity/review/countries";
import { matchName, readPassportZone, suggestDocumentNumber, suggestExpiry } from "@/lib/identity/review/document-text";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { prisma } from "@/lib/db/prisma";
import { readDocument } from "@/server/services/identity-engine";

export type ScannedDetails = { country: string | null; number: string | null; expires: string | null };

const MAX_BYTES = 4 * 1024 * 1024;
const NOTHING: ScannedDetails = { country: null, number: null, expires: null };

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

  const read = (text: string): ScannedDetails => {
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
    const { text } = await readDocument(Buffer.from(await photo.arrayBuffer()), 0, score);
    return read(text);
  } catch (err) {
    console.error("[identity-scan] could not read ID:", err instanceof Error ? err.message : "unknown error");
    return NOTHING;
  }
}
