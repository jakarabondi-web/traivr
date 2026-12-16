import { prisma } from "@/lib/db/prisma";
import { paypal, paypalReady } from "@/lib/payments/paypal-api";
import { failPayout, requeuePayout, settlePayout } from "@/server/services/payouts";
import { alertStaff } from "@/server/services/staff-mail";

type Batch = {
  batch_header: { batch_status: string };
  items?: { payout_item_id: string; transaction_id?: string; transaction_status?: string; errors?: { name?: string; message?: string } }[];
};

const FAILED = new Set(["FAILED", "RETURNED", "BLOCKED", "REFUNDED", "REVERSED", "CANCELED"]);
export const UNCLAIMED = "Waiting for the trainer to accept it in PayPal.";

/** Asks PayPal how one payout went and brings our records in line. Safe to repeat. */
export async function syncPayPalPayout(batchId: string): Promise<void> {
  const request = await prisma.payoutRequest.findFirst({ where: { provider: "PAYPAL", providerReference: batchId, status: "PROCESSING" } });
  if (!request) return;
  const batch = await paypal<Batch>("GET", `/v1/payments/payouts/${encodeURIComponent(batchId)}`);
  const item = batch.items?.[0];
  const status = item?.transaction_status;

  if (batch.batch_header.batch_status === "DENIED" || batch.batch_header.batch_status === "CANCELED" || status === "DENIED") {
    // Nearly always not enough money in our PayPal account. Nothing was sent.
    const why = item?.errors?.message ?? "PayPal turned it down. Check that there's enough money in the PayPal account, then send it again.";
    if (await requeuePayout({ provider: "PAYPAL", providerReference: batchId, reason: why })) await alertStaff("PayPal didn't send a payout", why, "/admin/payments");
  } else if (status === "SUCCESS") {
    await settlePayout({ provider: "PAYPAL", providerReference: batchId, transactionId: item?.transaction_id ?? item?.payout_item_id });
  } else if (status && FAILED.has(status)) {
    await failPayout({ provider: "PAYPAL", providerReference: batchId, reason: item?.errors?.message ?? "PayPal couldn't deliver the payment. Check the email on your PayPal account." });
  } else if (status === "UNCLAIMED") {
    const first = await prisma.payoutRequest.updateMany({ where: { id: request.id, status: "PROCESSING", failureReason: null }, data: { failureReason: UNCLAIMED } });
    if (first.count === 1) {
      await prisma.notification.create({
        data: { userId: request.userId, type: "payout_unclaimed", title: "Accept your PayPal payment", body: "We sent your payout, but PayPal is waiting for you. Sign in to PayPal with the email you gave us, or open an account with it, within 30 days.", link: "/trainer/payments" },
      });
    }
  }
}

/** Checks every PayPal payout still on its way, in case a message from PayPal never arrived. */
export async function syncOpenPayPalPayouts(limit = 40): Promise<number> {
  if (!paypalReady()) return 0;
  const open = await prisma.payoutRequest.findMany({ where: { provider: "PAYPAL", status: "PROCESSING", providerReference: { not: null } }, select: { providerReference: true }, orderBy: { requestedAt: "asc" }, take: limit });
  for (const r of open) await syncPayPalPayout(r.providerReference!).catch((err) => console.error("[paypal] payout", r.providerReference, err instanceof Error ? err.message : err));
  return open.length;
}
