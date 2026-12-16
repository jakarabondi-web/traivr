import type { Invoice } from "@prisma/client";

import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { invoiceEmail } from "@/emails/trainer";
import { stripe } from "@/lib/payments/stripe-api";
import {
  postInvoicePaid,
  postInvoiceSent,
  postInvoiceVoided,
  type LedgerClient,
} from "@/server/services/ledger";

export class InvoiceError extends Error {}

/**
 * Assigns the next sequential invoice number (INV-0001, INV-0002, …).
 * Runs inside the send transaction so two invoices sent at once can't get
 * the same number — the unique constraint on Invoice.number backstops it.
 */
async function nextInvoiceNumber(tx: LedgerClient): Promise<string> {
  const last = await tx.invoice.findFirst({
    where: { number: { not: null } },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  const lastSeq = last?.number ? parseInt(last.number.replace(/\D/g, ""), 10) : 0;
  return `INV-${String(lastSeq + 1).padStart(4, "0")}`;
}

async function transition(params: {
  invoiceId: string;
  actorId: string | null;
  from: ("DRAFT" | "SENT" | "PAID" | "OVERDUE" | "VOID")[];
  to: "DRAFT" | "SENT" | "PAID" | "OVERDUE" | "VOID";
  action: string;
  extra?: Record<string, unknown>;
  /** Kept with the activity record, such as the payment's reference. */
  note?: Record<string, string>;
  /** Posts the matching ledger entry inside the same transaction, so an
   *  invoice's status and the books can never disagree. */
  post?: (tx: LedgerClient, invoice: Invoice) => Promise<unknown>;
}) {
  const invoice = await prisma.invoice.findUnique({ where: { id: params.invoiceId } });
  if (!invoice) throw new InvoiceError("That invoice no longer exists.");
  if (!params.from.includes(invoice.status)) {
    throw new InvoiceError(`An invoice in ${invoice.status.toLowerCase()} status can't be moved to ${params.to.toLowerCase()}.`);
  }

  return prisma.$transaction(async (tx) => {
    // Only one of two clicks (or a click and Stripe) can move it, so the books
    // never get the same entry twice.
    const moved = await tx.invoice.updateMany({
      where: { id: params.invoiceId, status: invoice.status },
      data: { status: params.to, ...(params.extra ?? {}) },
    });
    if (moved.count === 0) throw new InvoiceError("This invoice has just been changed. Reload the page.");
    const updated = { ...invoice, status: params.to, ...(params.extra ?? {}) };

    if (params.post) await params.post(tx, invoice);

    await tx.auditLog.create({
      data: {
        actorId: params.actorId,
        action: params.action,
        entityType: "Invoice",
        entityId: params.invoiceId,
        metadata: params.note,
      },
    });

    return updated;
  });
}

export async function markInvoiceSent(params: { invoiceId: string; actorId: string }) {
  return transition({
    ...params,
    from: ["DRAFT"],
    to: "SENT",
    action: "invoice.sent",
    post: async (tx, invoice) => {
      // Issue the invoice number at send time — drafts stay unnumbered so
      // the sequence has no gaps from drafts that never go out.
      if (!invoice.number) {
        const number = await nextInvoiceNumber(tx);
        await tx.invoice.update({ where: { id: invoice.id }, data: { number } });
      }
      if (invoice.amountCents > 0) {
        await postInvoiceSent(tx, {
          invoiceId: invoice.id,
          organizationId: invoice.organizationId,
          amountCents: invoice.amountCents,
          actorId: params.actorId,
        });
      }
    },
  });
}

export function markInvoicePaid(params: { invoiceId: string; /** Null when Stripe or PayPal told us. */ actorId: string | null; note?: Record<string, string> }) {
  return transition({
    ...params,
    from: ["SENT", "OVERDUE"],
    to: "PAID",
    action: "invoice.paid",
    extra: { paidAt: new Date() },
    post: async (tx, invoice) => {
      if (invoice.amountCents > 0) {
        await postInvoicePaid(tx, {
          invoiceId: invoice.id,
          organizationId: invoice.organizationId,
          amountCents: invoice.amountCents,
          actorId: params.actorId,
        });
      }
    },
  });
}

export function voidInvoice(params: { invoiceId: string; actorId: string }) {
  return transition({
    ...params,
    from: ["DRAFT", "SENT", "OVERDUE"],
    to: "VOID",
    action: "invoice.voided",
    post: async (tx, invoice) => {
      // The work goes back to unbilled, so a corrected invoice can pick it up.
      await tx.earning.updateMany({ where: { invoiceId: invoice.id }, data: { invoiceId: null } });
      // Only a sent invoice ever reached the ledger; voiding a draft has
      // nothing to reverse.
      if (invoice.status !== "DRAFT" && invoice.amountCents > 0) {
        await postInvoiceVoided(tx, {
          invoiceId: invoice.id,
          organizationId: invoice.organizationId,
          amountCents: invoice.amountCents,
          actorId: params.actorId,
        });
      }
    },
  });
}

const DUE_DAYS = 30;

/** Accepted work this client hasn't been billed for, by project. Benchmarks are our cost, not theirs. */
export async function unbilledWork(organizationId: string, tx: LedgerClient = prisma) {
  const projects = await tx.project.findMany({ where: { organizationId }, select: { id: true, name: true } });
  const earnings = await tx.earning.findMany({
    where: { projectId: { in: projects.map((p) => p.id) }, invoiceId: null, submissionId: { not: null }, status: { in: ["APPROVED", "SCHEDULED", "PROCESSING", "PAID"] }, baseCents: { gt: 0 } },
    select: { id: true, projectId: true, baseCents: true, submissionId: true },
  });
  const gold = new Set(
    (await tx.taskSubmission.findMany({ where: { id: { in: earnings.map((e) => e.submissionId!) }, task: { isGold: true } }, select: { id: true } })).map((s) => s.id)
  );
  return projects
    .map((p) => ({ ...p, earnings: earnings.filter((e) => e.projectId === p.id && !gold.has(e.submissionId!)) }))
    .filter((p) => p.earnings.length > 0);
}

/** Drafts one invoice for everything a client has accepted and not yet been billed for. */
export async function draftInvoice(params: { organizationId: string; actorId: string }) {
  return prisma.$transaction(async (tx) => {
    // Two people pressing the button together must not bill the work twice.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`invoice:${params.organizationId}`}))`;
    const org = await tx.organization.findUnique({ where: { id: params.organizationId }, select: { feePercent: true } });
    if (!org) throw new InvoiceError("That company no longer exists.");
    if (org.feePercent === null) throw new InvoiceError("Set your fee for this company on the Clients page first.");
    const work = await unbilledWork(params.organizationId, tx);
    if (work.length === 0) throw new InvoiceError("There's no new accepted work to bill.");

    const lines = work.flatMap((p) => {
      // One line for each price, so quantity times unit always equals the amount.
      const byPrice = new Map<number, number>();
      for (const e of p.earnings) {
        const unit = Math.round(e.baseCents * (1 + org.feePercent! / 100));
        byPrice.set(unit, (byPrice.get(unit) ?? 0) + 1);
      }
      return [...byPrice].map(([unitCents, quantity]) => ({ projectId: p.id, description: `${p.name}: accepted tasks`, quantity, unitCents, amountCents: unitCents * quantity }));
    });
    const invoice = await tx.invoice.create({
      data: {
        organizationId: params.organizationId,
        amountCents: lines.reduce((sum, l) => sum + l.amountCents, 0),
        dueDate: new Date(Date.now() + DUE_DAYS * 86_400_000),
        lineItems: { create: lines },
      },
    });
    await tx.earning.updateMany({ where: { id: { in: work.flatMap((p) => p.earnings.map((e) => e.id)) } }, data: { invoiceId: invoice.id } });
    await tx.auditLog.create({ data: { actorId: params.actorId, organizationId: params.organizationId, action: "invoice.drafted", entityType: "Invoice", entityId: invoice.id, metadata: { amountCents: invoice.amountCents } } });
    return invoice;
  }, { timeout: 20_000 });
}

/** Marks an invoice paid from what Stripe or PayPal itself says. Repeats are ignored, and a wrong amount never counts. */
export async function recordOnlinePayment(params: { invoiceId: string; amountCents: number; currency: string; reference: string; via: "Stripe" | "PayPal" }) {
  const invoice = await prisma.invoice.findUnique({ where: { id: params.invoiceId } });
  if (!invoice) throw new InvoiceError("Payment for an unknown invoice.");
  if (invoice.status === "PAID") return invoice;
  if (params.currency.toLowerCase() !== "usd" || params.amountCents !== invoice.amountCents) {
    throw new InvoiceError(`Paid ${params.amountCents} ${params.currency}, but the invoice is for ${invoice.amountCents} usd.`);
  }
  return markInvoicePaid({ invoiceId: invoice.id, actorId: null, note: { via: params.via, reference: params.reference } });
}

/** A Stripe page where the client pays one invoice. */
export async function invoicePaymentLink(params: { invoiceId: string; organizationId: string }): Promise<string> {
  const invoice = await prisma.invoice.findFirst({ where: { id: params.invoiceId, organizationId: params.organizationId, status: { in: ["SENT", "OVERDUE"] } } });
  if (!invoice) throw new InvoiceError("This invoice can't be paid.");
  const session = await stripe<{ url: string }>("checkout/sessions", {
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(invoice.amountCents),
    "line_items[0][price_data][product_data][name]": `Invoice ${invoice.number ?? invoice.id.slice(0, 8)}`,
    "metadata[invoice_id]": invoice.id,
    success_url: `${appUrl()}/client/invoices?paid=1`,
    cancel_url: `${appUrl()}/client/invoices`,
  });
  return session.url;
}

/** Flags sent invoices whose due date has passed. */
export async function flagOverdueInvoices(now = new Date()): Promise<number> {
  return (await prisma.invoice.updateMany({ where: { status: "SENT", dueDate: { lt: now } }, data: { status: "OVERDUE" } })).count;
}

/** Tells a client's admins that an invoice is ready. */
export async function emailInvoice(invoiceId: string): Promise<void> {
  const invoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { organization: { select: { members: { where: { role: "ADMIN" }, select: { user: { select: { id: true, email: true } } } } } } },
  });
  const amount = (invoice.amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const due = invoice.dueDate?.toLocaleDateString("en-US", { dateStyle: "long" }) ?? "receipt";
  for (const { user } of invoice.organization.members) {
    await prisma.notification.create({ data: { userId: user.id, type: "invoice_sent", title: `Invoice ${invoice.number}`, body: `${amount}, due ${due}.`, link: "/client/invoices" } });
    await sendEmail({ to: user.email, ...invoiceEmail(invoice.number ?? "", amount, due) });
  }
}
