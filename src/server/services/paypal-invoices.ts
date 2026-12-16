import { randomUUID } from "node:crypto";

import { brand } from "@/config/brand";
import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/db/prisma";
import { later } from "@/lib/later";
import { fromPayPalAmount, paypal, PayPalError, paypalWebhookId, toPayPalAmount } from "@/lib/payments/paypal-api";
import { InvoiceError, recordOnlinePayment } from "@/server/services/invoices";
import { alertStaff } from "@/server/services/staff-mail";

type Capture = { id: string; status: string; amount?: { currency_code?: string; value?: string } };
type Order = {
  id: string;
  status: string;
  links?: { rel: string; href: string }[];
  purchase_units?: { custom_id?: string; amount?: { currency_code?: string; value?: string }; payments?: { captures?: Capture[] } }[];
};

/** A PayPal page where the client pays one invoice, by PayPal or card. */
export async function paypalPaymentLink(params: { invoiceId: string; organizationId: string }): Promise<string> {
  const invoice = await prisma.invoice.findFirst({ where: { id: params.invoiceId, organizationId: params.organizationId, status: { in: ["SENT", "OVERDUE"] } } });
  if (!invoice || invoice.amountCents <= 0) throw new InvoiceError("This invoice can't be paid.");

  // So PayPal can tell us about a payment even if the client closes the page early.
  later(async () => void (await paypalWebhookId()));

  const order = await paypal<Order>(
    "POST",
    "/v2/checkout/orders",
    {
      intent: "CAPTURE",
      purchase_units: [
        {
          custom_id: invoice.id,
          // PayPal refuses a second payment with the same invoice number.
          invoice_id: `${brand.name.toUpperCase()}-${invoice.number ?? invoice.id}`,
          description: `Invoice ${invoice.number ?? ""}`.trim(),
          amount: toPayPalAmount(invoice.amountCents),
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: brand.name,
            landing_page: "NO_PREFERENCE",
            shipping_preference: "NO_SHIPPING",
            user_action: "PAY_NOW",
            return_url: `${appUrl()}/client/invoices/paypal`,
            cancel_url: `${appUrl()}/client/invoices`,
          },
        },
      },
    },
    randomUUID()
  );
  const url = order.links?.find((l) => l.rel === "payer-action" || l.rel === "approve")?.href;
  if (!url) throw new PayPalError("PayPal sent no payment page.", "NO_LINK", false);
  return url;
}

export type PayPalOutcome = "paid" | "pending" | "declined" | "open";

/**
 * Takes the money for an order the client has approved and marks the invoice
 * paid. Runs when they come back to the site and again when PayPal messages
 * us, so it has to be safe to repeat. Everything is read from PayPal, never
 * from the browser or the message.
 */
export async function finishPayPalOrder(orderId: string): Promise<PayPalOutcome> {
  const path = `/v2/checkout/orders/${encodeURIComponent(orderId)}`;
  let order = await paypal<Order>("GET", path);
  const unit = order.purchase_units?.[0];
  const invoice = unit?.custom_id ? await prisma.invoice.findUnique({ where: { id: unit.custom_id } }) : null;
  // The PayPal account may also sell for another site. Those orders aren't ours to touch.
  if (!invoice) throw new InvoiceError("That payment isn't for one of our invoices.");

  if (order.status === "APPROVED") {
    if (invoice.status === "PAID") return "paid";
    // Checked before any money moves.
    if (invoice.status !== "SENT" && invoice.status !== "OVERDUE") throw new InvoiceError("This invoice can't be paid any more. You haven't been charged.");
    if (fromPayPalAmount(unit?.amount) !== invoice.amountCents) throw new InvoiceError("The amount doesn't match the invoice. You haven't been charged.");
    try {
      order = await paypal<Order>("POST", `${path}/capture`, {}, `capture-${orderId}`);
    } catch (err) {
      if (!(err instanceof PayPalError)) throw err;
      if (err.issue === "ORDER_ALREADY_CAPTURED") order = await paypal<Order>("GET", path);
      else if (err.unsure) return "pending";
      else {
        console.error("[paypal] capture", orderId, err.issue);
        return "declined";
      }
    }
  }

  const capture = order.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture) return "open";
  if (capture.status === "PENDING") return "pending";
  if (capture.status !== "COMPLETED") return "declined";
  try {
    await recordOnlinePayment({ invoiceId: invoice.id, amountCents: fromPayPalAmount(capture.amount) ?? 0, currency: capture.amount?.currency_code ?? "", reference: capture.id, via: "PayPal" });
  } catch (err) {
    if (!(err instanceof InvoiceError)) throw err;
    // Two visits at once can both get here. The second finds it already paid.
    const now = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { status: true } });
    if (now.status === "PAID") return "paid";
    // Money has arrived that the books can't place, so a person has to look.
    await alertStaff("PayPal payment needs a look", `PayPal payment ${capture.id} arrived for invoice ${invoice.number}, but it couldn't be recorded: ${err.message}`, "/admin/invoices");
    throw err;
  }
  return "paid";
}
