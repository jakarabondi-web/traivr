import crypto from "node:crypto";

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { datesIn } from "@/lib/identity/review/id-fields";
import { matchName, readPassportZone } from "@/lib/identity/review/document-text";
import { faceAdvice, type PhotoQuality } from "@/lib/identity/review/face-score";
import { livenessTurns } from "@/lib/identity/review/liveness";
import { numberAppears, triageOf, type Precheck } from "@/lib/identity/review/triage";
import { decryptField, encryptField } from "@/lib/security/field-encryption";
import { currentBucket, readPrivateFile, removePrivateFile, storePrivateFile } from "@/lib/storage/private-files";
import { analyseFaces, readDocument, type FaceAnalysis, type TurnFrame } from "@/server/services/identity-engine";

/** What was read from the ID. A gap is left for the reviewer to fill from the photo. */
export type SubmittedDetails = { country: string | null; number: string | null; expires: string | null; noExpiry: boolean };

export const sealDetails = (d: SubmittedDetails) => encryptField(JSON.stringify(d));

export function openDetails(sealed: string | null): SubmittedDetails | null {
  if (!sealed) return null;
  try {
    const d = JSON.parse(decryptField(sealed)) as Omit<SubmittedDetails, "noExpiry"> & { noExpiry?: boolean };
    // Older submissions had no separate answer: an empty date meant none.
    return { ...d, noExpiry: d.noExpiry ?? d.expires === null };
  } catch (err) {
    console.error("[identity-precheck] details could not be opened:", err);
    return null;
  }
}

export function qualityIssue(q: PhotoQuality): string | null {
  if (q.blurry) return "looks blurry";
  if (q.dark) return "is very dark";
  return q.bright ? "is overexposed" : null;
}

/** What to ask the trainer to fix before the photos reach a reviewer. */
export function retakeAdvice(f: FaceAnalysis, told: { idFaceTried?: boolean } = {}): string[] {
  const out: string[] = [];
  const doc = qualityIssue(f.documentQuality);
  const selfie = qualityIssue(f.selfieQuality);
  if (doc) out.push(`Your ID photo ${doc}. Use good light and hold the phone still.`);
  else if (!f.documentFace && !told.idFaceTried) out.push("We couldn't find the photo of your face on the ID. Show the side with your photo, with all four corners in view.");
  if (selfie) out.push(`Your selfie ${selfie}. Face a window or lamp.`);
  else if (!f.selfieFace) out.push("We couldn't find your face in the selfie. Look straight at the camera and keep the paper below your chin.");
  else if (f.selfieFaces > 1) out.push("There's more than one person in your selfie. Take it on your own.");
  if (out.length === 0 && f.turnsConfirmed === false) out.push("We couldn't confirm the head turns. Scan your face again, turning a little further each time.");
  return out;
}

/**
 * Runs the checks for a waiting submission and files it in the queue. Safe to
 * repeat, and harmless if it never finishes: the submission stays in the
 * queue for a person either way.
 */
export async function runPrecheck(
  userId: string,
  given?: { faces: FaceAnalysis; sentAnyway: boolean }
): Promise<void> {
  const record = await prisma.identityVerification.findUnique({
    where: { userId },
    include: { user: { select: { firstName: true, lastName: true } } },
  });
  if (!record || record.status !== "PENDING" || record.provider !== "manual" || record.precheckedAt) return;

  const ids = [record.documentAssetId, record.selfieAssetId];
  const assets = await prisma.fileAsset.findMany({ where: { id: { in: ids.filter((i): i is string => Boolean(i)) } } });
  const [documentAsset, selfieAsset] = ids.map((id) => assets.find((a) => a.id === id));
  if (!documentAsset || !selfieAsset) return;
  const [document, selfie] = await Promise.all([readPrivateFile(documentAsset), readPrivateFile(selfieAsset)]);
  if (!document || !selfie) return;

  const asked = livenessTurns(userId, record.attempts - 1);
  const turnAssets = await prisma.fileAsset.findMany({ where: { id: { in: record.livenessAssetIds } } });
  const turns: TurnFrame[] = [];
  for (const [i, id] of record.livenessAssetIds.entries()) {
    const asset = turnAssets.find((a) => a.id === id);
    const photo = asset ? await readPrivateFile(asset) : null;
    if (photo && asked[i]) turns.push({ photo, turn: asked[i] });
  }

  const details = openDetails(record.submittedDetails);
  const name = `${record.user.firstName} ${record.user.lastName}`;

  let faces: FaceAnalysis | null = given?.faces ?? null;
  if (!faces) {
    faces = await analyseFaces(document, selfie, { turns }).catch((err) => {
      console.error("[identity-precheck] face comparison failed:", err);
      return null;
    });
  }

  const compareName = (text: string) => {
    const zone = readPassportZone(text);
    return { zone, ...matchName(name, zone ? `${text}\n${zone.names}` : text) };
  };
  const read = await readDocument(document).catch(
    (err) => {
      console.error("[identity-precheck] text reading failed:", err);
      return null;
    }
  );
  const match = read ? compareName(read.text) : null;
  const readable = Boolean(read && read.text.replace(/\W/g, "").length > 15);

  // Printed text settles which way is up; compare again if the face guessed otherwise.
  if (faces && read && match && match.result !== "none" && read.rotation !== faces.documentRotation) {
    faces = await analyseFaces(document, selfie, { documentTurn: read.rotation, turns }).catch(() => faces);
  }

  const result: Precheck = {
    face: faces?.distance == null ? "unavailable" : faceAdvice(faces.distance),
    distance: faces?.distance ?? null,
    documentRotation: match && match.result !== "none" ? read!.rotation : (faces?.documentRotation ?? 0),
    documentFaces: faces?.documentFaces ?? 0,
    selfieFaces: faces?.selfieFaces ?? 0,
    documentIssue: faces ? qualityIssue(faces.documentQuality) : null,
    selfieIssue: faces ? qualityIssue(faces.selfieQuality) : null,
    name: readable && match ? match.result : "unreadable",
    missingNames: match?.missing ?? [],
    numberSeen: Boolean(
      details?.number && read && (numberAppears(details.number, read.text) || numberAppears(details.number, read.fields.number ?? ""))
    ),
    expirySeen: Boolean(
      details?.expires && read && (read.fields.expires === details.expires || [true, false].some((monthFirst) => datesIn(read.text, monthFirst).includes(details.expires!)))
    ),
    noExpiry: details?.noExpiry ?? false,
    sentAnyway: given?.sentAnyway ?? false,
    live: record.livenessAssetIds.length > 0 ? (faces?.turnsConfirmed ?? false) : null,
    countryMissing: !details?.country,
    expired: Boolean(details?.expires && details.expires < new Date().toISOString().slice(0, 10)),
    idUploaded: record.captureMethod === "LIVE_FACE",
    backMissing: record.documentType !== "PASSPORT" && !record.documentBackAssetId,
  };

  const reused = record.documentNumberHash
    ? await prisma.identityVerification.count({
        where: { documentNumberHash: record.documentNumberHash, userId: { not: userId }, status: "VERIFIED" },
      })
    : 0;

  const bucket = currentBucket();
  const stamp = crypto.randomUUID();
  const crops = (
    [
      ["documentFaceAssetId", faces?.documentFace],
      ["selfieFaceAssetId", faces?.selfieFace],
    ] as const
  ).flatMap(([field, body]) => (body ? [{ field, body, key: `identity-verification/${userId}/${stamp}-${field}` }] : []));

  const discard = () => Promise.all(crops.map((c) => removePrivateFile({ bucket, key: c.key }).catch(() => {})));
  try {
    await Promise.all(crops.map((c) => storePrivateFile({ key: c.key, body: c.body, contentType: "image/jpeg" })));
    await prisma.$transaction(async (tx) => {
      const saved: Partial<Record<"documentFaceAssetId" | "selfieFaceAssetId", string>> = {};
      for (const c of crops) {
        const asset = await tx.fileAsset.create({
          data: { ownerId: userId, bucket, key: c.key, contentType: "image/jpeg", sizeBytes: c.body.length },
        });
        saved[c.field] = asset.id;
      }
      // Only if nobody decided, resubmitted or finished this check meanwhile.
      const { count } = await tx.identityVerification.updateMany({
        where: { userId, status: "PENDING", submittedAt: record.submittedAt, precheckedAt: null },
        data: {
          ...saved,
          precheck: result as unknown as Prisma.InputJsonValue,
          triage: triageOf(result, reused > 0),
          precheckedAt: new Date(),
        },
      });
      if (count === 0) throw new Error("superseded");
    });
  } catch (err) {
    await discard();
    if (!(err instanceof Error && err.message === "superseded")) throw err;
  }
}
