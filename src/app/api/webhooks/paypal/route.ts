import { NextResponse } from "next/server";

import { paypalMessageIsReal, paypalReady } from "@/lib/payments/paypal-api";
import { InvoiceError } from "@/server/services/invoices";
import { finishPayPalOrder } from "@/server/services/paypal-invoices";
import { syncPayPalPayout } from "@/server/services/paypal-payouts";
import { alertStaff } from "@/server/services/staff-mail";

type Event = {
  event_type?: string;
  resource?: { id?: string; payout_batch_id?: string; batch_header?: { payout_batch_id?: string }; supplementary_data?: { related_ids?: { order_id?: string } } };
};

/**
 * POST /api/webhooks/paypal. PayPal tells us something changed. The message
 * only says what to look at: amounts and results are always read back from
 * PayPal. Any error here makes PayPal send it again, for up to three days.
 */
export async function POST(request: Request) {
  if (!paypalReady()) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  const body = await request.text();
  let event: Event;
  try {
    event = JSON.parse(body) as Event;
  } catch {
    return NextResponse.json({ error: "Bad message." }, { status: 400 });
  }
  if (!(await paypalMessageIsReal(body, request.headers))) return NextResponse.json({ error: "Bad signature." }, { status: 400 });

  const type = event.event_type ?? "";
  const r = event.resource ?? {};
  if (type === "CHECKOUT.ORDER.APPROVED" || type === "PAYMENT.CAPTURE.COMPLETED" || type === "PAYMENT.CAPTURE.DENIED") {
    const orderId = type === "CHECKOUT.ORDER.APPROVED" ? r.id : r.supplementary_data?.related_ids?.order_id;
    if (orderId) {
      try {
        await finishPayPalOrder(orderId);
      } catch (err) {
        // Sending it again wouldn't help, so note it and accept.
        if (!(err instanceof InvoiceError)) throw err;
        console.error("[paypal-webhook]", orderId, err.message);
      }
    }
  } else if (type === "PAYMENT.CAPTURE.REFUNDED" || type === "PAYMENT.CAPTURE.REVERSED") {
    await alertStaff("A PayPal payment was returned", `PayPal sent money back to a payer (${r.id ?? "no reference"}). If it was for a Traivr invoice, that invoice still shows as paid.`, "/admin/invoices");
  } else if (type.startsWith("PAYMENT.PAYOUTS")) {
    const batchId = r.payout_batch_id ?? r.batch_header?.payout_batch_id;
    if (batchId) await syncPayPalPayout(batchId);
  }
  return NextResponse.json({ received: true });
}
