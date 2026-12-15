import { prisma } from "@/lib/db/prisma";
import { documentNumberHash } from "@/lib/identity/review/document-hash";
import { simulationsAllowed } from "@/lib/simulation";
import { removePrivateFile } from "@/lib/storage/private-files";

export class IdentityReviewError extends Error {}

/** Re-check yearly, or when the ID itself expires if that is sooner. */
const VALIDITY_DAYS = 365;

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
}): Promise<void> {
  if (params.userId === params.reviewerId && !simulationsAllowed()) {
    throw new IdentityReviewError("You can't review your own ID. Ask another admin.");
  }

  const record = await prisma.identityVerification.findUnique({ where: { userId: params.userId } });
  if (!record || record.provider !== "manual" || record.status !== "PENDING") {
    throw new IdentityReviewError("This ID check has already been decided.");
  }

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

  const assetIds = [record.documentAssetId, record.selfieAssetId].filter((id): id is string => Boolean(id));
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
        documentNumberHash: hash,
        faceMatchScore: params.tool.distance === null ? null : Math.max(0, 1 - params.tool.distance),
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
        metadata: { notes: params.notes, faceTool: params.tool.face },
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
