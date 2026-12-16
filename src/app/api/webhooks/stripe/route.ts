import { NextResponse } from "next/server";

import { stripeSignatureValid } from "@/lib/payments/stripe-api";
import { InvoiceError, recordOnlinePayment } from "@/server/services/invoices";

/** POST /api/webhooks/stripe: Stripe tells us a client paid an invoice. */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 503 });
  const body = await request.text();
  if (!stripeSignatureValid(body, request.headers.get("stripe-signature"), secret)) return NextResponse.json({ error: "Bad signature." }, { status: 400 });

  const event = JSON.parse(body) as { type: string; data: { object: { id: string; payment_status?: string; amount_total?: number; currency?: string; metadata?: { invoice_id?: string } } } };
  const paid = event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded";
  const session = event.data.object;
  if (paid && session.payment_status === "paid" && session.metadata?.invoice_id) {
    try {
      await recordOnlinePayment({ invoiceId: session.metadata.invoice_id, amountCents: session.amount_total ?? 0, currency: session.currency ?? "", reference: session.id, via: "Stripe" });
    } catch (err) {
      // Nothing Stripe can fix by sending it again, so note it and accept.
      if (!(err instanceof InvoiceError)) throw err;
      console.error("[stripe-webhook]", session.id, err.message);
    }
  }
  return NextResponse.json({ received: true });
}
