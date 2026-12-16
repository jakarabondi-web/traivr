import { describe, expect, it, vi, beforeEach } from "vitest";

// Interactive-transaction fake: runs the callback against a tx client whose
// calls we can inspect, which is exactly how the service uses prisma.
const invoiceFindUnique = vi.fn();
const txInvoiceUpdate = vi.fn();
const txInvoiceUpdateMany = vi.fn();
const txEarningUpdateMany = vi.fn();
const txInvoiceFindFirst = vi.fn();
const txAuditLogCreate = vi.fn();
const txLedgerFindUnique = vi.fn();
const txLedgerCreate = vi.fn();

const tx = {
  invoice: {
    update: (...a: unknown[]) => txInvoiceUpdate(...a),
    updateMany: (...a: unknown[]) => txInvoiceUpdateMany(...a),
    findFirst: (...a: unknown[]) => txInvoiceFindFirst(...a),
  },
  earning: { updateMany: (...a: unknown[]) => txEarningUpdateMany(...a) },
  auditLog: { create: (...a: unknown[]) => txAuditLogCreate(...a) },
  ledgerTransaction: {
    findUnique: (...a: unknown[]) => txLedgerFindUnique(...a),
    create: (...a: unknown[]) => txLedgerCreate(...a),
  },
};

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    invoice: { findUnique: (...a: unknown[]) => invoiceFindUnique(...a) },
    $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  },
}));

const { markInvoiceSent, markInvoicePaid, recordOnlinePayment, voidInvoice, InvoiceError } = await import(
  "@/server/services/invoices"
);

const baseInvoice = {
  id: "inv-1",
  organizationId: "org-1",
  number: null,
  amountCents: 100_000,
  status: "DRAFT",
  dueDate: null,
  paidAt: null,
  createdAt: new Date(),
};

beforeEach(() => {
  invoiceFindUnique.mockReset();
  txInvoiceUpdate.mockReset().mockResolvedValue({});
  txInvoiceUpdateMany.mockReset().mockResolvedValue({ count: 1 });
  txEarningUpdateMany.mockReset().mockResolvedValue({ count: 0 });
  txInvoiceFindFirst.mockReset().mockResolvedValue(null);
  txAuditLogCreate.mockReset().mockResolvedValue({});
  txLedgerFindUnique.mockReset().mockResolvedValue(null);
  txLedgerCreate.mockReset().mockImplementation(({ data }) => Promise.resolve({ id: "t", ...data }));
});

function postedKinds() {
  return txLedgerCreate.mock.calls.map((c) => c[0].data.kind);
}

describe("invoice transitions post to the ledger", () => {
  it("sending posts invoice.sent and assigns the first invoice number", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice });
    await markInvoiceSent({ invoiceId: "inv-1", actorId: "admin-1" });

    expect(postedKinds()).toEqual(["invoice.sent"]);
    const numberUpdate = txInvoiceUpdate.mock.calls.find((c) => c[0].data.number);
    expect(numberUpdate?.[0].data.number).toBe("INV-0001");
  });

  it("numbering continues after the highest existing number", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice });
    txInvoiceFindFirst.mockResolvedValue({ number: "INV-0041" });
    await markInvoiceSent({ invoiceId: "inv-1", actorId: "admin-1" });
    const numberUpdate = txInvoiceUpdate.mock.calls.find((c) => c[0].data.number);
    expect(numberUpdate?.[0].data.number).toBe("INV-0042");
  });

  it("marking paid posts invoice.paid", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "SENT", number: "INV-0001" });
    await markInvoicePaid({ invoiceId: "inv-1", actorId: "admin-1" });
    expect(postedKinds()).toEqual(["invoice.paid"]);
  });

  it("voiding a sent invoice posts the reversal", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "SENT", number: "INV-0001" });
    await voidInvoice({ invoiceId: "inv-1", actorId: "admin-1" });
    expect(postedKinds()).toEqual(["invoice.voided"]);
  });

  it("voiding a draft posts nothing — a draft never reached the ledger", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "DRAFT" });
    await voidInvoice({ invoiceId: "inv-1", actorId: "admin-1" });
    expect(txLedgerCreate).not.toHaveBeenCalled();
  });

  it("posts nothing when another click got there first", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "SENT" });
    txInvoiceUpdateMany.mockResolvedValue({ count: 0 });
    await expect(markInvoicePaid({ invoiceId: "inv-1", actorId: "admin-1" })).rejects.toThrow(InvoiceError);
    expect(txLedgerCreate).not.toHaveBeenCalled();
  });

  it("puts the work back to unbilled when an invoice is voided", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "SENT" });
    await voidInvoice({ invoiceId: "inv-1", actorId: "admin-1" });
    expect(txEarningUpdateMany).toHaveBeenCalledWith({ where: { invoiceId: "inv-1" }, data: { invoiceId: null } });
  });

  it("only accepts a Stripe payment for the full amount, and once", async () => {
    const pay = (amountCents: number, currency = "usd") => recordOnlinePayment({ invoiceId: "inv-1", amountCents, currency, reference: "cs_1", via: "Stripe" });
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "SENT" });
    await expect(pay(99)).rejects.toThrow(InvoiceError);
    await expect(pay(100_000, "kes")).rejects.toThrow(InvoiceError);
    expect(txLedgerCreate).not.toHaveBeenCalled();
    await pay(100_000);
    expect(postedKinds()).toEqual(["invoice.paid"]);
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "PAID" });
    await pay(100_000);
    expect(postedKinds()).toEqual(["invoice.paid"]);
  });

  it("still refuses illegal transitions", async () => {
    invoiceFindUnique.mockResolvedValue({ ...baseInvoice, status: "PAID" });
    await expect(voidInvoice({ invoiceId: "inv-1", actorId: "admin-1" })).rejects.toThrow(
      InvoiceError
    );
    expect(txLedgerCreate).not.toHaveBeenCalled();
  });
});
