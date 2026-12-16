import { NextResponse } from "next/server";

import { appUrl } from "@/lib/app-url";
import { InvoiceError } from "@/server/services/invoices";
import { finishPayPalOrder } from "@/server/services/paypal-invoices";

/** Where PayPal sends the client back to after they approve a payment. */
export async function GET(request: Request) {
  const orderId = new URL(request.url).searchParams.get("token") ?? "";
  let result = "error";
  if (/^[A-Z0-9]{8,40}$/i.test(orderId)) {
    try {
      result = await finishPayPalOrder(orderId);
    } catch (err) {
      console.error("[paypal-return]", orderId, err instanceof Error ? err.message : err);
      if (err instanceof InvoiceError) result = "stopped";
    }
  }
  return NextResponse.redirect(`${appUrl()}/client/invoices?paypal=${result}`, 303);
}
