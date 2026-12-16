"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { later } from "@/lib/later";
import { requireTenant } from "@/server/services/tenant";
import { paypalReady } from "@/lib/payments/paypal-api";
import { paypalPaymentLink } from "@/server/services/paypal-invoices";
import { assertCan } from "@/lib/permissions/can";
import { draftInvoice, emailInvoice, InvoiceError, invoicePaymentLink, markInvoicePaid, markInvoiceSent, voidInvoice } from "@/server/services/invoices";

export type ActionState = { status: "idle" | "success" | "error"; message?: string };

const schema = z.object({ invoiceId: z.string().min(1) });

export async function markSentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  assertCan(session.user.roles, "payment.approve");

  const parsed = schema.safeParse({ invoiceId: formData.get("invoiceId") });
  if (!parsed.success) return { status: "error", message: "Invalid request." };

  try {
    await markInvoiceSent({ invoiceId: parsed.data.invoiceId, actorId: session.user.id });
    later(() => emailInvoice(parsed.data.invoiceId));
  } catch (err) {
    if (err instanceof InvoiceError) return { status: "error", message: err.message };
    throw err;
  }

  revalidatePath("/admin/invoices");
  return { status: "success", message: "Invoice sent." };
}

export async function markPaidAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  assertCan(session.user.roles, "payment.approve");

  const parsed = schema.safeParse({ invoiceId: formData.get("invoiceId") });
  if (!parsed.success) return { status: "error", message: "Invalid request." };

  try {
    await markInvoicePaid({ invoiceId: parsed.data.invoiceId, actorId: session.user.id });
  } catch (err) {
    if (err instanceof InvoiceError) return { status: "error", message: err.message };
    throw err;
  }

  revalidatePath("/admin/invoices");
  return { status: "success", message: "Invoice marked paid." };
}

export async function voidAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  assertCan(session.user.roles, "payment.approve");

  const parsed = schema.safeParse({ invoiceId: formData.get("invoiceId") });
  if (!parsed.success) return { status: "error", message: "Invalid request." };

  try {
    await voidInvoice({ invoiceId: parsed.data.invoiceId, actorId: session.user.id });
  } catch (err) {
    if (err instanceof InvoiceError) return { status: "error", message: err.message };
    throw err;
  }

  revalidatePath("/admin/invoices");
  return { status: "success", message: "Invoice voided." };
}

/** Finance: one draft for all of a client's accepted, unbilled work. */
export async function createInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  assertCan(session.user.roles, "payment.approve");
  try {
    await draftInvoice({ organizationId: String(formData.get("organizationId") ?? ""), actorId: session.user.id });
  } catch (err) {
    if (err instanceof InvoiceError) return { status: "error", message: err.message };
    throw err;
  }
  revalidatePath("/admin/invoices");
  return { status: "success", message: "Draft created. Check it, then send it." };
}

/** Client: pay an invoice on PayPal's page, or Stripe's where only that is connected. */
export async function payInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  const tenant = await requireTenant();
  if (!tenant.isOrgAdmin) return { status: "error", message: "Ask a company admin to pay this." };
  let url: string;
  try {
    const which = { invoiceId: String(formData.get("invoiceId") ?? ""), organizationId: tenant.organizationId };
    url = paypalReady() ? await paypalPaymentLink(which) : await invoicePaymentLink(which);
  } catch (err) {
    console.error("[invoice-pay]", err instanceof Error ? err.message : err);
    return { status: "error", message: err instanceof InvoiceError ? err.message : "The payment page didn't open. Try again in a minute." };
  }
  redirect(url);
}
