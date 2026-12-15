import { isDisallowedSimulatedIdentity } from "@/lib/simulation";
import crypto from "node:crypto";

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { documentNumberHash } from "@/lib/identity/review/document-hash";
import { livenessTurns } from "@/lib/identity/review/liveness";
import { analyseFaces } from "@/server/services/identity-engine";
import { retakeAdvice, runPrecheck, sealDetails, type SubmittedDetails } from "@/server/services/identity-precheck";
import {
  currentBucket,
  isPrivateStorageAvailable,
  removePrivateFile,
  storePrivateFile,
} from "@/lib/storage/private-files";
import { MAX_VERIFICATION_ATTEMPTS } from "@/server/services/identity-verification";

export class ManualVerificationError extends Error {}

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 8 * 1024 * 1024;

function validateImage(label: string, file: File) {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new ManualVerificationError(`${label} must be a JPEG, PNG, or WebP image.`);
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new ManualVerificationError(`${label} is too large — 8MB maximum.`);
  }
}

/** The declared type comes from the browser; check what the file really is. */
function assertImageBytes(label: string, b: Buffer) {
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const webp = b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
  if (!jpeg && !png && !webp) throw new ManualVerificationError(`${label} isn't a readable image. Take the photo again.`);
}

/**
 * The free, human-reviewed alternative to a vendor: a trainer uploads an ID
 * photo and a selfie directly, and an admin decides via reviewVerification()
 * (src/server/services/identity-verification.ts), same as they would for a
 * vendor's NEEDS_REVIEW result.
 *
 * This is the one place in the app that stores real identity images — see
 * the doc comment on IdentityVerification.documentAssetId in schema.prisma.
 * reviewVerification() deletes both objects the moment a decision is
 * recorded, so the retention window is "until reviewed," not indefinite.
 */
export async function submitManualVerification(params: {
  userId: string;
  email: string;
  documentFile: File;
  selfieFile: File;
  documentBackFile: File | null;
  documentType: string | null;
  /** Their browser says the ID came from the live scanner. Only ever used to ask for more care, never less. */
  documentScanned: boolean;
  /** Head-turn frames from a live scan, in the order asked. Empty for uploads. */
  turnFiles: File[];
  details: SubmittedDetails;
  /** The trainer was asked for better photos and chose to send these. */
  sendAnyway: boolean;
  consentVersion: string;
  ipAddress?: string;
}): Promise<{ status: "retake"; advice: string[] } | { status: "submitted"; finish: () => Promise<void> }> {
  if (!isPrivateStorageAvailable()) {
    throw new ManualVerificationError(
      "Manual verification isn't available in this environment yet. Ask an administrator."
    );
  }

  const existing = await prisma.identityVerification.findUnique({ where: { userId: params.userId } });
  const simulated = isDisallowedSimulatedIdentity(existing?.providerRef);
  const expired = Boolean(existing?.expiresAt && existing.expiresAt <= new Date());
  if (existing?.status === "VERIFIED" && !simulated && !expired) {
    throw new ManualVerificationError("Your identity is already verified.");
  }
  // A second submission would orphan the photos already waiting.
  if (existing?.status === "PENDING" && existing.provider === "manual") {
    throw new ManualVerificationError("Your photos are already with our team for review.");
  }
  if (existing && !simulated && !expired && existing.attempts >= MAX_VERIFICATION_ATTEMPTS) {
    throw new ManualVerificationError(
      "You've reached the maximum number of verification attempts. Contact support to continue."
    );
  }

  validateImage("ID photo", params.documentFile);
  validateImage("Selfie", params.selfieFile);
  if (params.documentBackFile) validateImage("Back of the ID", params.documentBackFile);

  const [documentBuffer, selfieBuffer] = await Promise.all([
    params.documentFile.arrayBuffer().then((b) => Buffer.from(b)),
    params.selfieFile.arrayBuffer().then((b) => Buffer.from(b)),
  ]);

  const asked = livenessTurns(params.userId, existing && !simulated && !expired ? existing.attempts : 0);
  const live = params.turnFiles.length > 0;
  if (live && params.turnFiles.length !== asked.length) throw new ManualVerificationError("The face scan didn't finish. Please scan again.");
  params.turnFiles.forEach((f) => validateImage("Face scan", f));
  const turnBuffers = await Promise.all(params.turnFiles.map(async (f) => Buffer.from(await f.arrayBuffer())));
  turnBuffers.forEach((b) => assertImageBytes("Face scan", b));

  assertImageBytes("ID photo", documentBuffer);
  assertImageBytes("Selfie", selfieBuffer);
  const backBuffer = params.documentBackFile ? Buffer.from(await params.documentBackFile.arrayBuffer()) : null;
  if (backBuffer) assertImageBytes("Back of the ID", backBuffer);

  // Look at the photos before accepting them, so a bad one is fixed now rather
  // than after a reviewer's wait. If the check itself breaks, accept them: a
  // person will look either way.
  const faces = await analyseFaces(documentBuffer, selfieBuffer, {
    turns: turnBuffers.map((photo, i) => ({ photo, turn: asked[i]! })),
  }).catch((err) => {
    console.error("[manual-identity] photo check unavailable:", err);
    return null;
  });
  const advice = faces ? retakeAdvice(faces) : [];
  // Never a hard stop: the detector misses some real faces, and that must not
  // lock anyone out.
  if (advice.length > 0 && !params.sendAnyway) return { status: "retake", advice };

  const stamp = crypto.randomUUID();
  const documentKey = `identity-verification/${params.userId}/${stamp}-document`;
  const selfieKey = `identity-verification/${params.userId}/${stamp}-selfie`;

  const backKey = backBuffer ? `identity-verification/${params.userId}/${stamp}-back` : null;
  const turnKeys = turnBuffers.map((_, i) => `identity-verification/${params.userId}/${stamp}-turn${i}`);

  const bucket = currentBucket();
  const discard = () =>
    Promise.all([documentKey, selfieKey, ...(backKey ? [backKey] : []), ...turnKeys].map((k) => removePrivateFile({ bucket, key: k }).catch(() => {})));

  try {
    await Promise.all([
      storePrivateFile({ key: documentKey, body: documentBuffer, contentType: params.documentFile.type }),
      storePrivateFile({ key: selfieKey, body: selfieBuffer, contentType: params.selfieFile.type }),
      ...(backKey ? [storePrivateFile({ key: backKey, body: backBuffer!, contentType: params.documentBackFile!.type })] : []),
      ...turnKeys.map((key, i) => storePrivateFile({ key, body: turnBuffers[i]!, contentType: params.turnFiles[i]!.type })),
    ]);
  } catch (err) {
    console.error("[manual-identity] upload failed:", err);
    await discard();
    throw new ManualVerificationError("Upload failed. Try again in a moment.");
  }

  const save = prisma.$transaction(async (tx) => {
    const [documentAsset, selfieAsset] = await Promise.all([
      tx.fileAsset.create({
        data: { ownerId: params.userId, bucket, key: documentKey, contentType: params.documentFile.type, sizeBytes: params.documentFile.size },
      }),
      tx.fileAsset.create({
        data: { ownerId: params.userId, bucket, key: selfieKey, contentType: params.selfieFile.type, sizeBytes: params.selfieFile.size },
      }),
    ]);

    const livenessAssetIds: string[] = [];
    for (const [i, key] of turnKeys.entries()) {
      const asset = await tx.fileAsset.create({
        data: { ownerId: params.userId, bucket, key, contentType: params.turnFiles[i]!.type, sizeBytes: turnBuffers[i]!.length },
      });
      livenessAssetIds.push(asset.id);
    }
    const backAsset = backKey
      ? await tx.fileAsset.create({
          data: { ownerId: params.userId, bucket, key: backKey, contentType: params.documentBackFile!.type, sizeBytes: backBuffer!.length },
        })
      : null;
    const capture = {
      captureMethod: !live ? "UPLOAD" : params.documentScanned ? "LIVE" : "LIVE_FACE",
      livenessAssetIds,
      documentBackAssetId: backAsset?.id ?? null,
      documentType: params.documentType,
    };

    await tx.consentRecord.create({
      data: {
        userId: params.userId,
        type: "biometric_identity_verification",
        version: params.consentVersion,
        ipAddress: params.ipAddress,
      },
    });

    await tx.identityVerification.upsert({
      where: { userId: params.userId },
      create: {
        userId: params.userId,
        status: "PENDING",
        provider: "manual",
        documentAssetId: documentAsset.id,
        selfieAssetId: selfieAsset.id,
        attempts: 1,
        submittedAt: new Date(),
        submittedDetails: sealDetails(params.details),
        documentNumberHash: documentNumberHash(params.details.country, params.details.number),
        ...capture,
      },
      update: {
        status: "PENDING",
        provider: "manual",
        providerRef: null,
        documentAssetId: documentAsset.id,
        selfieAssetId: selfieAsset.id,
        attempts: simulated || expired ? 1 : { increment: 1 },
        submittedAt: new Date(),
        // A fresh submission — any prior automated check outcomes no longer
        // apply, and a reviewer shouldn't see stale PASS/FAIL badges next to
        // images from a different attempt.
        documentAuthentic: null,
        livenessPassed: null,
        faceMatchPassed: null,
        duplicateCheckPassed: null,
        faceMatchScore: null,
        expiresAt: null,
        verifiedAt: null,
        reviewedBy: null,
        reviewedAt: null,
        notes: null,
        submittedDetails: sealDetails(params.details),
        documentNumberHash: documentNumberHash(params.details.country, params.details.number),
        ...capture,
        triage: null,
        precheck: Prisma.DbNull,
        precheckedAt: null,
        documentFaceAssetId: null,
        selfieFaceAssetId: null,
        claimedBy: null,
        claimedAt: null,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: params.userId,
        action: "identity.manual_submitted",
        entityType: "IdentityVerification",
        entityId: params.userId,
      },
    });
  });

  // Never leave photos behind that no record points at.
  await save.catch(async (err) => {
    await discard();
    throw err;
  });

  return {
    status: "submitted",
    finish: () =>
      runPrecheck(params.userId, faces ? { faces, sentAnyway: advice.length > 0 } : undefined).catch((err) =>
        console.error("[manual-identity] precheck failed:", err)
      ),
  };
}
