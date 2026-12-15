import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { documentNumberHash } from "@/lib/identity/review/document-hash";
import type { Precheck } from "@/lib/identity/review/triage";
import { simulationsAllowed } from "@/lib/simulation";
import { removePrivateFile } from "@/lib/storage/private-files";

export class IdentityReviewError extends Error {}

/** Re-check yearly, or when the ID itself expires if that is sooner. */
const VALIDITY_DAYS = 365;

/** A reviewer who walks away frees the submission after this long. */
const CLAIM_MINUTES = 10;
const claimCutoff = () => new Date(Date.now() - CLAIM_MINUTES * 60_000);

/** Who is working on this now, if anyone. */
export function activeClaim(r: { claimedBy: string | null; claimedAt: Date | null }): string | null {
  return r.claimedBy && r.claimedAt && r.claimedAt > claimCutoff() ? r.claimedBy : null;
}

export type IdReuse = "VERIFIED" | "PENDING" | "FAILED";

/** For each submission, the most serious other use of the same ID, if any. */
export async function idReuse(
  records: Array<{ userId: string; documentNumberHash: string | null }>
): Promise<Map<string, IdReuse>> {
  const hashes = records.map((r) => r.documentNumberHash).filter((h): h is string => Boolean(h));
  const found = new Map<string, IdReuse>();
  if (hashes.length === 0) return found;
  const rows = await prisma.identityVerification.findMany({
    where: { documentNumberHash: { in: hashes }, status: { in: ["VERIFIED", "PENDING", "FAILED"] } },
    select: { userId: true, status: true, documentNumberHash: true },
  });
  for (const r of records) {
    const others = rows.filter((o) => o.documentNumberHash === r.documentNumberHash && o.userId !== r.userId);
    const worst = (["VERIFIED", "PENDING", "FAILED"] as const).find((s) => others.some((o) => o.status === s));
    if (worst) found.set(r.userId, worst);
  }
  return found;
}

/** Takes a submission for one reviewer. Returns the other reviewer's name if it is already taken. */
export async function claimReview(userId: string, reviewerId: string): Promise<{ ok: true } | { ok: false; by: string }> {
  const { count } = await prisma.identityVerification.updateMany({
    where: {
      userId,
      provider: "manual",
      status: "PENDING",
      OR: [{ claimedBy: null }, { claimedBy: reviewerId }, { claimedAt: null }, { claimedAt: { lte: claimCutoff() } }],
    },
    data: { claimedBy: reviewerId, claimedAt: new Date() },
  });
  if (count > 0) return { ok: true };
  const record = await prisma.identityVerification.findUnique({ where: { userId }, select: { claimedBy: true, status: true } });
  const other = record?.claimedBy && record.status === "PENDING"
    ? await prisma.user.findUnique({ where: { id: record.claimedBy }, select: { firstName: true, lastName: true } })
    : null;
  return { ok: false, by: other ? `${other.firstName} ${other.lastName}` : "" };
}

/** Gives back the submissions this reviewer has closed. */
export async function releaseClaims(reviewerId: string, userIds: string[]): Promise<void> {
  await prisma.identityVerification.updateMany({
    where: { claimedBy: reviewerId, status: "PENDING", userId: { in: userIds } },
    data: { claimedBy: null, claimedAt: null },
  });
}

/**
 * The next "looks good" submission nobody else has, longest wait first.
 * `holding` are ones this reviewer already has on screen.
 */
export async function claimNextReady(reviewerId: string, holding: string[]) {
  for (let tries = 0; tries < 8; tries++) {
    const next = await prisma.identityVerification.findFirst({
      where: {
        provider: "manual",
        status: "PENDING",
        triage: "READY",
        userId: { notIn: simulationsAllowed() ? holding : [...holding, reviewerId] },
        OR: [{ claimedBy: null }, { claimedBy: reviewerId }, { claimedAt: null }, { claimedAt: { lte: claimCutoff() } }],
      },
      orderBy: { submittedAt: "asc" },
      include: { user: { select: { firstName: true, lastName: true } } },
    });
    if (!next) return null;

    // Another account may have turned up with this ID since it was sorted.
    const reuse = (await idReuse([next])).get(next.userId);
    if (reuse) {
      await prisma.identityVerification.updateMany({
        where: { userId: next.userId, status: "PENDING" },
        data: { triage: reuse === "VERIFIED" ? "PROBLEM" : "LOOK" },
      });
      continue;
    }
    if ((await claimReview(next.userId, reviewerId)).ok) return next;
  }
  return null;
}

export type DocumentMatch = { userId: string; name: string; status: string };

/** Other accounts that have used this same ID, whatever the outcome was. */
export async function findDocumentMatches(params: {
  userId: string;
  country: string;
  number: string;
}): Promise<DocumentMatch[]> {
  const rows = await prisma.identityVerification.findMany({
    where: {
      documentNumberHash: documentNumberHash(params.country, params.number),
      userId: { not: params.userId },
    },
    select: { userId: true, status: true, user: { select: { firstName: true, lastName: true } } },
    take: 5,
  });
  return rows.map((r) => ({ userId: r.userId, status: r.status, name: `${r.user.firstName} ${r.user.lastName}` }));
}

export type ToolResult = { face: "alike" | "unclear" | "different" | "unavailable"; distance: number | null };

export async function decideManualIdentity(params: {
  userId: string;
  reviewerId: string;
  approve: boolean;
  notes: string;
  country: string | null;
  documentNumber: string | null;
  /** yyyy-mm-dd, or null when the ID has no expiry date. */
  documentExpires: string | null;
  tool: ToolResult;
  /** Decided on the quick screen rather than the full one. */
  quick?: boolean;
}): Promise<void> {
  if (params.userId === params.reviewerId && !simulationsAllowed()) {
    throw new IdentityReviewError("You can't review your own ID. Ask another admin.");
  }

  const record = await prisma.identityVerification.findUnique({ where: { userId: params.userId } });
  if (!record || record.provider !== "manual" || record.status !== "PENDING") {
    throw new IdentityReviewError("This ID check has already been decided.");
  }

  const holder = activeClaim(record);
  if (holder && holder !== params.reviewerId) {
    throw new IdentityReviewError("Another reviewer is working on this one.");
  }

  // Prefer what the server measured over what the browser reports.
  const checked = record.precheck as Precheck | null;
  const tool: ToolResult = checked ? { face: checked.face, distance: checked.distance } : params.tool;

  const now = new Date();
  const hash =
    params.country && params.documentNumber ? documentNumberHash(params.country, params.documentNumber) : null;
  let expiresAt: Date | null = null;

  if (params.approve) {
    if (!hash) throw new IdentityReviewError("Enter the ID number and country before approving.");
    expiresAt = new Date(now.getTime() + VALIDITY_DAYS * 86_400_000);
    if (params.documentExpires) {
      const documentExpiry = new Date(`${params.documentExpires}T23:59:59Z`);
      if (documentExpiry <= now) throw new IdentityReviewError("This ID has expired, so it can't be approved.");
      if (documentExpiry < expiresAt) expiresAt = documentExpiry;
    }
    const taken = (
      await findDocumentMatches({ userId: params.userId, country: params.country!, number: params.documentNumber! })
    ).filter((m) => m.status === "VERIFIED");
    if (taken.length > 0) {
      const open = await prisma.riskFlag.findFirst({
        where: { userId: params.userId, signal: "duplicate_identity_document", status: "OPEN" },
        select: { id: true },
      });
      if (!open) {
        await prisma.riskFlag.create({
          data: {
            userId: params.userId,
            signal: "duplicate_identity_document",
            severity: "high",
            details: { otherUserIds: taken.map((t) => t.userId) },
          },
        });
      }
      throw new IdentityReviewError(`This ID is already verified on ${taken[0]!.name}'s account, so it can't be approved here.`);
    }
  }

  const assetIds = [record.documentAssetId, record.documentBackAssetId, record.selfieAssetId, record.documentFaceAssetId, record.selfieFaceAssetId, ...record.livenessAssetIds].filter((id): id is string => Boolean(id));
  const assets = assetIds.length ? await prisma.fileAsset.findMany({ where: { id: { in: assetIds } } }) : [];

  await prisma.$transaction(async (tx) => {
    // Conditional, so two reviewers deciding at once can't both win.
    const claimed = await tx.identityVerification.updateMany({
      where: { userId: params.userId, provider: "manual", status: "PENDING", submittedAt: record.submittedAt },
      data: {
        status: params.approve ? "VERIFIED" : "FAILED",
        reviewedBy: params.reviewerId,
        reviewedAt: now,
        verifiedAt: params.approve ? now : null,
        expiresAt,
        notes: params.approve ? null : params.notes,
        documentCountry: params.country,
        // A rejected ID stays on record, so it is noticed if it comes back.
        documentNumberHash: hash ?? record.documentNumberHash,
        faceMatchScore: tool.distance === null ? null : Math.max(0, 1 - tool.distance),
        ...(params.approve
          ? {
              documentAuthentic: "PASS" as const,
              livenessPassed: "PASS" as const,
              faceMatchPassed: "PASS" as const,
              duplicateCheckPassed: "PASS" as const,
            }
          : {}),
        documentAssetId: null,
        selfieAssetId: null,
        documentBackAssetId: null,
        documentFaceAssetId: null,
        selfieFaceAssetId: null,
        livenessAssetIds: [],
        submittedDetails: null,
        precheck: Prisma.DbNull,
        triage: null,
        claimedBy: null,
        claimedAt: null,
      },
    });
    if (claimed.count === 0) throw new IdentityReviewError("This ID check has already been decided.");

    await tx.auditLog.create({
      data: {
        actorId: params.reviewerId,
        action: params.approve ? "identity.manually_approved" : "identity.manually_rejected",
        entityType: "IdentityVerification",
        entityId: params.userId,
        // Kept so decisions that went against the tool can be found later.
        metadata: { notes: params.notes, faceTool: tool.face, queue: record.triage, quick: params.quick ?? false },
      },
    });
    await tx.notification.create({
      data: {
        userId: params.userId,
        type: "identity_reviewed",
        title: params.approve ? "Identity verified" : "Identity verification unsuccessful",
        body: params.approve ? "Your identity has been verified. You can now be matched to projects." : params.notes,
        link: "/trainer/verification",
      },
    });
    if (assetIds.length) await tx.fileAsset.deleteMany({ where: { id: { in: assetIds } } });
  });

  // The decision stands even if storage is briefly unreachable.
  await Promise.all(
    assets.map((a) =>
      removePrivateFile(a).catch((err) => console.error("[identity-review] failed to delete stored photo:", err))
    )
  );
}

/** Oldest first: the order people have been waiting. */
export async function pendingManualReviews() {
  return prisma.identityVerification.findMany({
    where: { provider: "manual", status: "PENDING" },
    orderBy: { submittedAt: "asc" },
    include: { user: { select: { firstName: true, lastName: true, email: true } } },
  });
}
