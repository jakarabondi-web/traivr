import { prisma } from "@/lib/db/prisma";
import { getPayoutProvider, type PayoutProviderKey } from "@/lib/payments";
import { simulationsAllowed } from "@/lib/simulation";
import { decryptFieldOrLegacy } from "@/lib/security/field-encryption";
import { postPayoutPaid } from "@/server/services/ledger";

export class PayoutError extends Error {}

/** Starts the note on a payout that was sent without a clear answer. */
export const UNSURE = "No answer yet. ";

function mpesaProviderAmount(amountCents: number): number | null {
  const rate = Number(process.env.MPESA_USD_TO_KES_RATE);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const amount = Math.round((amountCents / 100) * rate);
  return amount > 0 ? amount : null;
}

/**
 * Approves and executes a payout request against its provider.
 * Marks the covered earnings PAID on success, or releases them back to the
 * wallet on failure so the trainer can retry.
 */
export async function processPayoutRequest(params: {
  payoutRequestId: string;
  actorId: string;
}): Promise<{ status: "PAID" | "FAILED" | "PROCESSING"; mocked: boolean; detail: string }> {
  const request = await prisma.payoutRequest.findUnique({
    where: { id: params.payoutRequestId },
    include: { paymentAccount: true, user: true },
  });

  if (!request) throw new PayoutError("Payout request not found.");
  if (request.userId === params.actorId) throw new PayoutError("Someone else has to approve your own payout.");
  // Sent once with no clear answer. The provider refuses repeats, so it can be sent again.
  const again = request.status === "PROCESSING" && request.failureReason?.startsWith(UNSURE) === true;
  if (!again && request.status !== "REQUESTED" && request.status !== "APPROVED") {
    throw new PayoutError(`Payout request is already ${request.status.toLowerCase()}.`);
  }

  // Checked before anything is written: the request stays in the queue and the
  // earnings stay reserved, so it can be approved once the provider is live.
  const provider = getPayoutProvider(request.provider);
  if (provider.manual || (provider.isMocked() && !simulationsAllowed())) {
    throw new PayoutError(
      `${provider.label} isn't connected, so the site can't send this. Pay it yourself, then choose Record payment.`
    );
  }

  // Only one click can take it out of the queue, so it can't be sent twice.
  const claimed = await prisma.payoutRequest.updateMany({
    where: again ? { id: request.id, status: "PROCESSING", failureReason: request.failureReason } : { id: request.id, status: { in: ["REQUESTED", "APPROVED"] } },
    data: { status: "PROCESSING", processedBy: params.actorId, failureReason: null },
  });
  if (claimed.count === 0) throw new PayoutError("Someone else is already handling this payout.");

  const providerAmount = request.provider === "MPESA" ? mpesaProviderAmount(request.amountCents) : undefined;
  if (request.provider === "MPESA" && providerAmount === null) {
    await prisma.payoutRequest.update({
      where: { id: request.id },
      data: { status: "APPROVED", processedBy: null, failureReason: "M-Pesa exchange rate is not configured." },
    });
    throw new PayoutError("M-Pesa payouts require MPESA_USD_TO_KES_RATE before they can be issued.");
  }
  const destination =
    request.provider === "MPESA"
      ? request.paymentAccount.mpesaPhoneNumber
        ? decryptFieldOrLegacy(request.paymentAccount.mpesaPhoneNumber)
        : ""
      : request.provider === "PAYPAL" && request.paymentAccount.externalId
        ? decryptFieldOrLegacy(request.paymentAccount.externalId)
        : request.paymentAccount.externalId ?? "";

  const result = await provider.send({
    payoutRequestId: request.id,
    amountCents: request.amountCents,
    // M-Pesa is intentionally disabled until its KES settlement amount is
    // explicitly recorded; USD cents must never be reinterpreted as KES.
    currency: request.provider === "MPESA" ? "KES" : "USD",
    providerAmount: providerAmount ?? undefined,
    destination,
    // After a refusal the old reference is kept, which makes the next attempt's name new.
    reference: `traivr_payout_${request.id}${request.providerReference ? `_${request.providerReference.slice(-8)}` : ""}`,
  });

  if (result.ok === "unsure") {
    await prisma.payoutRequest.update({ where: { id: request.id }, data: { failureReason: `${UNSURE}${result.failureReason}` } });
    throw new PayoutError(result.failureReason);
  }
  if (result.ok === "held") {
    await prisma.payoutRequest.update({ where: { id: request.id }, data: { status: "REQUESTED", processedBy: null, failureReason: result.failureReason } });
    throw new PayoutError(result.failureReason);
  }

  if (result.ok === "pending") {
    await prisma.payoutRequest.update({
      where: { id: request.id },
      data: { status: "PROCESSING", providerReference: result.providerReference },
    });
    return { status: "PROCESSING", mocked: false, detail: `Provider accepted payout ${result.providerReference}; awaiting settlement callback.` };
  }

  if (!result.ok) {
    await prisma.$transaction([
      prisma.payoutRequest.update({
        where: { id: request.id },
        data: { status: "FAILED", failureReason: result.failureReason, processedAt: new Date() },
      }),
      // Release the earnings so the trainer can request again.
      prisma.earning.updateMany({
        where: { payoutRequestId: request.id },
        data: { payoutRequestId: null },
      }),
      prisma.notification.create({
        data: {
          userId: request.userId,
          type: "payout_failed",
          title: "Payout failed",
          body: `${result.failureReason} Your earnings are available to request again.`,
          link: "/trainer/payments",
        },
      }),
      prisma.auditLog.create({
        data: {
          actorId: params.actorId,
          action: "payout.failed",
          entityType: "PayoutRequest",
          entityId: request.id,
          metadata: { reason: result.failureReason, mocked: result.mocked },
        },
      }),
    ]);
    return { status: "FAILED", mocked: result.mocked, detail: result.failureReason };
  }

  await prisma.$transaction(async (tx) => {
    await tx.payoutRequest.update({
      where: { id: request.id },
      data: { status: "PAID", providerReference: result.providerReference, processedAt: new Date() },
    });
    await tx.earning.updateMany({
      where: { payoutRequestId: request.id },
      data: { status: "PAID" },
    });
    // Cash actually left the platform — book it in the same transaction
    // that marks the payout paid, so the journal can never disagree with
    // the payout's status.
    await postPayoutPaid(tx, {
      payoutRequestId: request.id,
      userId: request.userId,
      amountCents: request.amountCents,
      actorId: params.actorId,
      description: `Payout via ${provider.label} (${result.providerReference})`,
    });
    await tx.notification.create({
      data: {
        userId: request.userId,
        type: "payout_sent",
        title: "Payout sent",
        body: `${(request.amountCents / 100).toFixed(2)} was sent via ${provider.label}.`,
        link: "/trainer/payments",
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: params.actorId,
        action: "payout.paid",
        entityType: "PayoutRequest",
        entityId: request.id,
        metadata: {
          amountCents: request.amountCents,
          provider: request.provider,
          providerReference: result.providerReference,
          mocked: result.mocked,
        },
      },
    });
  });

  return { status: "PAID", mocked: result.mocked, detail: result.providerReference };
}

type Sent = { provider: PayoutProviderKey; providerReference: string };
const onItsWay = (p: Sent) => ({ provider: p.provider, providerReference: p.providerReference, status: "PROCESSING" as const });

/** The provider says the money arrived. Repeats change nothing. */
export async function settlePayout(params: Sent & { transactionId?: string }): Promise<boolean> {
  const request = await prisma.payoutRequest.findFirst({ where: onItsWay(params) });
  if (!request) return false;
  const reference = params.transactionId ?? params.providerReference;
  const label = getPayoutProvider(params.provider).label;
  return prisma.$transaction(async (tx) => {
    // Only one of two messages at once can settle it, so it's booked once.
    const claimed = await tx.payoutRequest.updateMany({ where: { id: request.id, status: "PROCESSING" }, data: { status: "PAID", providerReference: reference, failureReason: null, processedAt: new Date() } });
    if (claimed.count === 0) return false;
    await tx.earning.updateMany({ where: { payoutRequestId: request.id }, data: { status: "PAID" } });
    await postPayoutPaid(tx, { payoutRequestId: request.id, userId: request.userId, amountCents: request.amountCents, actorId: null, description: `Payout via ${label} (${reference})` });
    await tx.notification.create({ data: { userId: request.userId, type: "payout_sent", title: "Payout sent", body: `$${(request.amountCents / 100).toFixed(2)} was sent via ${label}.`, link: "/trainer/payments" } });
    await tx.auditLog.create({ data: { actorId: null, action: "payout.paid", entityType: "PayoutRequest", entityId: request.id, metadata: { provider: params.provider, providerReference: params.providerReference, transactionId: params.transactionId ?? null, callback: true } } });
    return true;
  });
}

/** The provider says the money didn't arrive. The earnings go back to the trainer's wallet. */
export async function failPayout(params: Sent & { reason: string }): Promise<boolean> {
  const request = await prisma.payoutRequest.findFirst({ where: onItsWay(params) });
  if (!request) return false;
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.payoutRequest.updateMany({ where: { id: request.id, status: "PROCESSING" }, data: { status: "FAILED", failureReason: params.reason, processedAt: new Date() } });
    if (claimed.count === 0) return false;
    await tx.earning.updateMany({ where: { payoutRequestId: request.id }, data: { payoutRequestId: null } });
    await tx.notification.create({ data: { userId: request.userId, type: "payout_failed", title: "Payout failed", body: `${params.reason} Your earnings are available to request again.`, link: "/trainer/payments" } });
    await tx.auditLog.create({ data: { actorId: null, action: "payout.failed", entityType: "PayoutRequest", entityId: request.id, metadata: { provider: params.provider, callback: true, reason: params.reason } } });
    return true;
  });
}

/** Refused because of our own account, such as too little money in it. Back in the queue, and the trainer isn't told it failed. */
export async function requeuePayout(params: Sent & { reason: string }): Promise<boolean> {
  const moved = await prisma.payoutRequest.updateMany({ where: onItsWay(params), data: { status: "REQUESTED", processedBy: null, failureReason: params.reason } });
  return moved.count === 1;
}

export async function rejectPayoutRequest(params: {
  payoutRequestId: string;
  actorId: string;
  reason: string;
}) {
  const request = await prisma.payoutRequest.findUnique({ where: { id: params.payoutRequestId } });
  if (!request) throw new PayoutError("Payout request not found.");
  // Never while it's being sent: the money may already have left, and declining
  // would put the same earnings back in the wallet.
  if (request.status !== "REQUESTED" && request.status !== "APPROVED") throw new PayoutError(`This payout is already ${request.status.toLowerCase()}, so it can't be declined.`);

  await prisma.$transaction([
    prisma.payoutRequest.update({
      where: { id: request.id },
      data: {
        status: "REJECTED",
        failureReason: params.reason,
        processedAt: new Date(),
        processedBy: params.actorId,
      },
    }),
    prisma.earning.updateMany({ where: { payoutRequestId: request.id }, data: { payoutRequestId: null } }),
    prisma.notification.create({
      data: {
        userId: request.userId,
        type: "payout_rejected",
        title: "Payout request declined",
        body: params.reason,
        link: "/trainer/support",
      },
    }),
    prisma.auditLog.create({
      data: {
        actorId: params.actorId,
        action: "payout.rejected",
        entityType: "PayoutRequest",
        entityId: request.id,
        metadata: { reason: params.reason },
      },
    }),
  ]);
}

/**
 * Records a payment someone made outside the site (M-Pesa, PayPal, Wise or a
 * bank), with the reference from the receipt. Also settles one the site sent
 * but never heard back about.
 */
export async function recordManualPayout(params: { payoutRequestId: string; actorId: string; reference: string }) {
  const request = await prisma.payoutRequest.findUnique({ where: { id: params.payoutRequestId } });
  if (!request) throw new PayoutError("Payout request not found.");
  if (request.userId === params.actorId) throw new PayoutError("Someone else has to record your own payout.");
  const used = await prisma.payoutRequest.findFirst({ where: { providerReference: params.reference, id: { not: request.id } }, select: { id: true } });
  if (used) throw new PayoutError("That reference is already on another payout. Check the receipt.");

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.payoutRequest.updateMany({
      where: { id: request.id, status: { in: ["REQUESTED", "APPROVED", "PROCESSING"] } },
      data: { status: "PAID", providerReference: params.reference, failureReason: null, processedAt: new Date(), processedBy: params.actorId },
    });
    if (claimed.count === 0) throw new PayoutError(`This payout is already ${request.status.toLowerCase()}.`);
    await tx.earning.updateMany({ where: { payoutRequestId: request.id }, data: { status: "PAID" } });
    await postPayoutPaid(tx, { payoutRequestId: request.id, userId: request.userId, amountCents: request.amountCents, actorId: params.actorId, description: `Payout recorded by hand (${params.reference})` });
    await tx.notification.create({ data: { userId: request.userId, type: "payout_sent", title: "Payout sent", body: `$${(request.amountCents / 100).toFixed(2)} is on its way. Reference: ${params.reference}`, link: "/trainer/payments" } });
    await tx.auditLog.create({ data: { actorId: params.actorId, action: "payout.recorded", entityType: "PayoutRequest", entityId: request.id, metadata: { amountCents: request.amountCents, provider: request.provider, reference: params.reference } } });
  });
}
