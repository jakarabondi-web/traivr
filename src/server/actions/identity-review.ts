"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { identityDecisionEmail } from "@/emails/identity";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { ISSUING_COUNTRIES, ISSUING_COUNTRY_CODES } from "@/lib/identity/review/countries";
import { normaliseDocumentNumber } from "@/lib/identity/review/document-hash";
import { livenessTurns, type Turn } from "@/lib/identity/review/liveness";
import type { Precheck } from "@/lib/identity/review/triage";
import { assertCan } from "@/lib/permissions/can";
import { openDetails, runPrecheck } from "@/server/services/identity-precheck";
import {
  activeClaim,
  claimNextReady,
  claimReview,
  decideManualIdentity,
  findDocumentMatches,
  IdentityReviewError,
  pendingManualReviews,
  releaseClaims,
  type DocumentMatch,
} from "@/server/services/manual-identity-review";

const country = z.string().refine((c) => ISSUING_COUNTRY_CODES.has(c), "Choose the country that issued the ID.");
const number = z
  .string()
  .max(40)
  .refine((n) => normaliseDocumentNumber(n).length >= 5, "Enter the full ID number.");

async function reviewer() {
  const session = await auth();
  if (!session?.user) throw new Error("Not signed in.");
  assertCan(session.user.roles, "trainer.approve");
  return session.user;
}

export async function checkIdentityDocument(input: {
  userId: string;
  country: string;
  number: string;
}): Promise<{ ok: true; matches: DocumentMatch[] } | { ok: false }> {
  await reviewer();
  const parsed = z.object({ userId: z.string().min(1), country, number }).safeParse(input);
  if (!parsed.success) return { ok: false };
  return { ok: true, matches: await findDocumentMatches(parsed.data) };
}

const tool = z.object({
  face: z.enum(["alike", "unclear", "different", "unavailable"]),
  distance: z.number().min(0).max(5).nullable(),
});

const decision = z.discriminatedUnion("approve", [
  z.object({
    approve: z.literal(true),
    userId: z.string().min(1),
    country,
    documentNumber: number,
    documentExpires: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    noExpiry: z.boolean(),
    checks: z.array(z.literal(true, "Confirm all four checks first.")).length(4),
    tool,
  }),
  z.object({
    approve: z.literal(false),
    userId: z.string().min(1),
    country: z.string().nullable(),
    documentNumber: z.string().max(40).nullable(),
    reason: z.string().trim().min(10, "Tell the trainer what to fix.").max(500),
    tool,
  }),
]);

export type DecisionInput = z.input<typeof decision>;
export type DecisionResult = { ok: true; nextUserId: string | null } | { ok: false; message: string };

export async function decideIdentity(input: DecisionInput): Promise<DecisionResult> {
  const me = await reviewer();
  const parsed = decision.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the details." };
  const d = parsed.data;

  if (d.approve && !d.documentExpires && !d.noExpiry) {
    return { ok: false, message: "Enter the expiry date, or tick that this ID has none." };
  }

  const countryOk = d.country !== null && ISSUING_COUNTRY_CODES.has(d.country);
  const numberOk = d.documentNumber !== null && normaliseDocumentNumber(d.documentNumber).length >= 5;
  const notes = d.approve ? "Name, face, code and document confirmed by reviewer." : d.reason;

  try {
    await decideManualIdentity({
      userId: d.userId,
      reviewerId: me.id,
      approve: d.approve,
      notes,
      country: countryOk ? d.country : null,
      documentNumber: countryOk && numberOk ? d.documentNumber : null,
      documentExpires: d.approve && !d.noExpiry ? d.documentExpires : null,
      tool: d.tool,
    });
  } catch (err) {
    if (err instanceof IdentityReviewError) return { ok: false, message: err.message };
    throw err;
  }

  after(() => tellTrainer(d.userId, d.approve, notes));

  revalidatePath("/admin/identity");
  revalidatePath("/admin/compliance");
  // Skip ones a colleague has open.
  const next = (await pendingManualReviews()).find((v) => {
    const holder = activeClaim(v);
    return v.userId !== d.userId && v.triage !== "READY" && (!holder || holder === me.id);
  });
  return { ok: true, nextUserId: next?.userId ?? null };
}

async function tellTrainer(userId: string, approved: boolean, notes: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, firstName: true } });
  if (!user) return;
  // The decision is already recorded; a mail failure changes nothing.
  await sendEmail({ to: user.email, ...identityDecisionEmail(user.firstName, approved, notes) }).catch((err) =>
    console.error("[identity] decision email failed:", err)
  );
}

/** Marks a submission as being worked on by this reviewer. */
export async function openReview(userId: string): Promise<{ ok: true } | { ok: false; by: string }> {
  const me = await reviewer();
  return claimReview(z.string().min(1).parse(userId), me.id);
}

export async function leaveReviews(userIds: string[]): Promise<void> {
  const me = await reviewer();
  await releaseClaims(me.id, z.array(z.string()).max(5).parse(userIds));
}

export type QuickCard = {
  userId: string;
  name: string;
  turnFrames: Array<{ url: string; turn: Turn }>;
  country: string;
  number: string;
  expires: string | null;
  documentFaceUrl: string;
  selfieFaceUrl: string;
  documentUrl: string;
  documentBackUrl: string | null;
  selfieUrl: string;
  documentRotation: number;
};

/** The next "looks good" submission, ready to show. */
export async function nextQuickCard(holding: string[]): Promise<{ card: QuickCard | null; remaining: number }> {
  const me = await reviewer();
  const held = z.array(z.string()).max(5).parse(holding);
  for (let tries = 0; tries < 5; tries++) {
    const next = await claimNextReady(me.id, held);
    if (!next) return { card: null, remaining: 0 };
    const details = openDetails(next.submittedDetails);
    if (!details?.country || !details.number || !next.documentFaceAssetId || !next.selfieFaceAssetId || !next.documentAssetId || !next.selfieAssetId) {
      // Not enough to show on one card; the full screen can handle it.
      await prisma.identityVerification.updateMany({
        where: { userId: next.userId, status: "PENDING" },
        data: { triage: "LOOK", claimedBy: null, claimedAt: null },
      });
      continue;
    }
    const image = (id: string) => `/api/admin/identity-image/${id}`;
    return {
      card: {
        userId: next.userId,
        name: `${next.user.firstName} ${next.user.lastName}`,
        turnFrames: next.livenessAssetIds.map((id, i) => ({ url: image(id), turn: livenessTurns(next.userId, next.attempts - 1)[i] ?? "left" })),
        country: ISSUING_COUNTRIES.find((c) => c.code === details.country)?.name ?? details.country,
        number: details.number,
        expires: details.expires,
        documentFaceUrl: image(next.documentFaceAssetId),
        selfieFaceUrl: image(next.selfieFaceAssetId),
        documentUrl: image(next.documentAssetId),
        documentBackUrl: next.documentBackAssetId ? image(next.documentBackAssetId) : null,
        selfieUrl: image(next.selfieAssetId),
        documentRotation: (next.precheck as Precheck | null)?.documentRotation ?? 0,
      },
      remaining: await prisma.identityVerification.count({
        where: { provider: "manual", status: "PENDING", triage: "READY" },
      }),
    };
  }
  return { card: null, remaining: 0 };
}

const quickDecision = z.discriminatedUnion("approve", [
  z.object({ approve: z.literal(true), userId: z.string().min(1) }),
  z.object({
    approve: z.literal(false),
    userId: z.string().min(1),
    reason: z.string().trim().min(10, "Tell the trainer what to fix.").max(500),
  }),
]);

/** Approve or reject from the quick screen, using the details read from the ID. */
export async function decideQuick(input: z.input<typeof quickDecision>): Promise<{ ok: true } | { ok: false; message: string }> {
  const me = await reviewer();
  const parsed = quickDecision.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the details." };
  const d = parsed.data;

  const record = await prisma.identityVerification.findUnique({ where: { userId: d.userId } });
  const details = openDetails(record?.submittedDetails ?? null);
  if (!record || record.status !== "PENDING") return { ok: false, message: "This ID check has already been decided." };
  // One tap is only for submissions the checks found nothing wrong with.
  if (d.approve && (record.triage !== "READY" || !details?.country || !details.number)) {
    return { ok: false, message: "This one needs the full review screen." };
  }

  const notes = d.approve ? "Name, face, code and document confirmed by reviewer." : d.reason;
  try {
    await decideManualIdentity({
      userId: d.userId,
      reviewerId: me.id,
      approve: d.approve,
      notes,
      country: details?.country ?? null,
      documentNumber: details?.number ?? null,
      documentExpires: details?.expires ?? null,
      tool: { face: "unavailable", distance: null },
      quick: true,
    });
  } catch (err) {
    if (err instanceof IdentityReviewError) return { ok: false, message: err.message };
    throw err;
  }
  after(() => tellTrainer(d.userId, d.approve, notes));
  return { ok: true };
}

/** Puts a quick-screen submission aside for a closer look. */
export async function setAside(userId: string): Promise<void> {
  await reviewer();
  await prisma.identityVerification.updateMany({
    where: { userId: z.string().min(1).parse(userId), status: "PENDING", triage: "READY" },
    data: { triage: "LOOK" },
  });
}

/**
 * Finishes checks that never completed, one per call. Normally they run when
 * the trainer submits; this catches any the server was cut off during.
 */
export async function runWaitingCheck(): Promise<{ left: number }> {
  await reviewer();
  const waiting = {
    provider: "manual",
    status: "PENDING" as const,
    precheckedAt: null,
    submittedAt: { lt: new Date(Date.now() - 90_000) },
  };
  const next = await prisma.identityVerification.findFirst({ where: waiting, orderBy: { submittedAt: "asc" }, select: { userId: true } });
  if (!next) return { left: 0 };
  await runPrecheck(next.userId).catch((err) => console.error("[identity] waiting check failed:", err));
  // Whatever went wrong, don't try the same one for ever.
  await prisma.identityVerification.updateMany({
    where: { userId: next.userId, status: "PENDING", precheckedAt: null },
    data: { precheckedAt: new Date(), triage: "LOOK" },
  });
  revalidatePath("/admin/identity");
  return { left: await prisma.identityVerification.count({ where: waiting }) };
}
