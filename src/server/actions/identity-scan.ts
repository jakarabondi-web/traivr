"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { openReading, photoPrint, sealHandoff, sealReading } from "@/lib/identity/handoff";
import { documentKind } from "@/lib/identity/review/id-fields";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { documentShowsFace, readDocument, warmFaces } from "@/server/services/identity-engine";
import { warmReader } from "@/server/services/identity-ocr";
import { scannerFor } from "@/server/services/identity-scan-access";

/** How a photo of an ID came out. The details themselves stay on the server side, sealed in `note`. */
export type IdCheck = {
  /** Enough was read to move straight on. */
  good: boolean;
  number: boolean;
  expiry: boolean;
  /** yyyy-mm-dd when the ID is out of date. */
  expiredOn: string | null;
  /** Lines of print seen: none means there is no ID in view. */
  lines: number;
  /** One page holds everything, so there is no back to show. */
  passport: boolean;
  /** A short scrambled mark for each word of print, to tell one side of an ID from the other. */
  marks: string[];
  note: string | null;
};

const MAX_BYTES = 4 * 1024 * 1024;
const NOTHING: IdCheck = { good: false, number: false, expiry: false, expiredOn: null, lines: 0, passport: false, marks: [], note: null };

/** Reads one camera frame or photo of an ID. Nothing is stored or logged. */
export async function checkIdPhoto(formData: FormData): Promise<IdCheck> {
  const who = await scannerFor(text(formData, "handoff"));
  const photo = formData.get("document");
  if (!who || !(photo instanceof File) || photo.size === 0 || photo.size > MAX_BYTES) return NOTHING;

  // The scanner looks several times while the ID is being lined up.
  const limited = await checkRateLimit({ bucket: "identity-scan", id: who.id, limit: 120, windowMs: 3_600_000 });
  if (!limited.ok) return NOTHING;

  try {
    const bytes = Buffer.from(await photo.arrayBuffer());
    const { text: print, fields, words, rotation } = await readDocument(bytes);
    const kind = documentKind(print, Boolean(fields.number));
    const today = new Date().toISOString().slice(0, 10);
    const expiry = Boolean(fields.expires) || fields.noExpiry;
    const expiredOn = fields.expires && fields.expires < today ? fields.expires : null;
    return {
      good: Boolean(fields.number) && expiry && !expiredOn,
      number: Boolean(fields.number) || fields.numberChoices.length > 0,
      expiry,
      expiredOn,
      lines: words.length,
      passport: kind === "PASSPORT",
      marks: [...new Set(print.toUpperCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3))].slice(0, 60)
        .map((w) => photoPrint(Buffer.from(`${who.id}:${w}`)).slice(0, 8)),
      note: sealReading({
        userId: who.id,
        photo: photoPrint(bytes),
        country: fields.country,
        number: fields.number,
        expires: fields.expires,
        noExpiry: fields.noExpiry,
        kind,
        turn: rotation,
      }),
    };
  } catch (err) {
    console.error("[identity-scan] could not read ID:", err instanceof Error ? err.message : "unknown error");
    return NOTHING;
  }
}

/**
 * Whether the portrait on an ID photo can be found. Asked while the ID is being
 * turned over, so a front without a visible photo is caught at the camera and
 * not after the face scan. Says yes when it can't tell. Nothing is stored.
 */
export async function checkIdFace(formData: FormData): Promise<boolean> {
  const who = await scannerFor(text(formData, "handoff"));
  const photo = formData.get("document");
  if (!who || !(photo instanceof File) || photo.size === 0 || photo.size > MAX_BYTES) return true;
  const limited = await checkRateLimit({ bucket: "identity-scan-face", id: who.id, limit: 40, windowMs: 3_600_000 });
  if (!limited.ok) return true;
  try {
    const bytes = Buffer.from(await photo.arrayBuffer());
    const note = text(formData, "note");
    const reading = note ? openReading(note) : null;
    const turn = reading && reading.userId === who.id && reading.photo === photoPrint(bytes) ? (reading.turn ?? 0) : 0;
    return await documentShowsFace(bytes, turn);
  } catch (err) {
    console.error("[identity-scan] could not look for a face:", err instanceof Error ? err.message : "unknown error");
    return true;
  }
}

/** Starts the reader while the camera opens, so the first look isn't the slow one. */
export async function prepareScanner(handoff: string | null): Promise<void> {
  if (!(await scannerFor(handoff))) return;
  await Promise.all([warmReader(), warmFaces()]).catch((err) => console.error("[identity-scan] reader didn't start:", err instanceof Error ? err.message : err));
}

/** A link that lets this person's phone do the scan without signing in again. */
export async function phoneScanLink(): Promise<string | null> {
  const session = await auth();
  if (!session?.user) return null;
  const record = await prisma.identityVerification.findUnique({ where: { userId: session.user.id }, select: { attempts: true } });
  return `/scan/${sealHandoff({ userId: session.user.id, attempts: record?.attempts ?? 0 })}`;
}

const event = z.object({
  what: z.enum(["opened", "camera-problem", "id-read", "id-tapped", "id-kept-anyway", "id-upload", "stuck", "face-done", "left"]),
  detail: z.string().max(60).optional(),
  seconds: z.number().min(0).max(3600).optional(),
  looks: z.number().int().min(0).max(500).optional(),
  camera: z.string().regex(/^\d{1,5}x\d{1,5}$/).optional(),
});

/** Notes how a scan went, so problems on real phones can be found. No photo, detail or name is ever included. */
export async function noteScan(input: z.input<typeof event>, handoff: string | null): Promise<void> {
  const parsed = event.safeParse(input);
  if (!parsed.success) return;
  const who = await scannerFor(handoff);
  if (!who) return;
  const limited = await checkRateLimit({ bucket: "identity-scan-note", id: who.id, limit: 100, windowMs: 3_600_000 });
  if (!limited.ok) return;
  const agent = (await headers()).get("user-agent") ?? "";
  const device = /iPhone|iPad/.test(agent) ? "ios" : /Android/.test(agent) ? "android" : "computer";
  const browser = /CriOS|Chrome/.test(agent) ? "chrome" : /FxiOS|Firefox/.test(agent) ? "firefox" : /Safari/.test(agent) ? "safari" : "other";
  console.info("[identity-scan] note", JSON.stringify({ ...parsed.data, device, browser, viaPhone: who.viaPhone }));
}

const text = (f: FormData, key: string) => {
  const v = f.get(key);
  return typeof v === "string" && v !== "" ? v : null;
};
