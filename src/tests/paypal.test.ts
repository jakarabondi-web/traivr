import { beforeEach, describe, expect, it, vi } from "vitest";

/** Money rules for PayPal: read everything from PayPal, never charge the wrong amount, never pay or book twice. */

const invoiceFindUnique = vi.fn();
const recordOnlinePayment = vi.fn();
const alertStaff = vi.fn();
class InvoiceError extends Error {}

vi.mock("@/lib/db/prisma", () => ({ prisma: { invoice: { findUnique: (...a: unknown[]) => invoiceFindUnique(...a), findUniqueOrThrow: (...a: unknown[]) => invoiceFindUnique(...a) } } }));
vi.mock("@/server/services/invoices", () => ({ InvoiceError, recordOnlinePayment: (...a: unknown[]) => recordOnlinePayment(...a) }));
vi.mock("@/server/services/staff-mail", () => ({ alertStaff: async (...a: unknown[]) => alertStaff(...a) }));

const { finishPayPalOrder } = await import("@/server/services/paypal-invoices");
const { fromPayPalAmount, paypalMessageIsReal, paypalReady, toPayPalAmount } = await import("@/lib/payments/paypal-api");
const { paypalProvider } = await import("@/lib/payments/paypal");

type Call = { method: string; path: string; body: string };
let calls: Call[] = [];
let answers: Record<string, () => Response | Promise<Response>> = {};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const order = (status: string, value = "28.00", capture?: string, custom = "inv-1") => ({
  id: "ORDER1",
  status,
  purchase_units: [{ custom_id: custom, amount: { currency_code: "USD", value }, payments: capture ? { captures: [{ id: "CAP1", status: capture, amount: { currency_code: "USD", value } }] } : undefined }],
});

beforeEach(() => {
  calls = [];
  answers = {};
  process.env.PAYPAL_CLIENT_ID = "id";
  process.env.PAYPAL_CLIENT_SECRET = "secret";
  process.env.PAYPAL_WEBHOOK_ID = "WH1";
  delete process.env.PAYPAL_ENVIRONMENT;
  delete process.env.VERCEL_ENV;
  invoiceFindUnique.mockReset().mockResolvedValue({ id: "inv-1", number: "INV-0001", status: "SENT", amountCents: 2800 });
  recordOnlinePayment.mockReset().mockResolvedValue({});
  alertStaff.mockReset();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    if (path === "/v1/oauth2/token") return json({ access_token: "t", expires_in: 3600 });
    const key = `${init.method} ${path}`;
    calls.push({ method: init.method!, path, body: String(init.body ?? "") });
    if (!answers[key]) throw new Error(`unexpected ${key}`);
    return answers[key]!();
  });
});
const GET = "GET /v2/checkout/orders/ORDER1";
const CAPTURE = "POST /v2/checkout/orders/ORDER1/capture";
const captured = () => calls.some((c) => c.path.endsWith("/capture"));

describe("taking an invoice payment", () => {
  it("captures an approved order and books exactly what PayPal says arrived", async () => {
    answers = { [GET]: () => json(order("APPROVED")), [CAPTURE]: () => json(order("COMPLETED", "28.00", "COMPLETED")) };
    expect(await finishPayPalOrder("ORDER1")).toBe("paid");
    expect(recordOnlinePayment).toHaveBeenCalledWith({ invoiceId: "inv-1", amountCents: 2800, currency: "USD", reference: "CAP1", via: "PayPal" });
  });
  it("takes no money when the amount, the invoice or its state is wrong", async () => {
    answers = { [GET]: () => json(order("APPROVED", "1.00")) };
    await expect(finishPayPalOrder("ORDER1")).rejects.toThrow("haven't been charged");
    answers = { [GET]: () => json(order("APPROVED")) };
    invoiceFindUnique.mockResolvedValue({ id: "inv-1", status: "VOID", amountCents: 2800 });
    await expect(finishPayPalOrder("ORDER1")).rejects.toThrow("haven't been charged");
    invoiceFindUnique.mockResolvedValue(null);
    await expect(finishPayPalOrder("ORDER1")).rejects.toThrow(InvoiceError);
    expect(captured()).toBe(false);
  });
  it("doesn't charge again when the invoice is already paid", async () => {
    answers = { [GET]: () => json(order("APPROVED")) };
    invoiceFindUnique.mockResolvedValue({ id: "inv-1", status: "PAID", amountCents: 2800 });
    expect(await finishPayPalOrder("ORDER1")).toBe("paid");
    expect(captured()).toBe(false);
  });
  it("never calls it paid while PayPal is still checking, or after a refusal", async () => {
    answers = { [GET]: () => json(order("APPROVED")), [CAPTURE]: () => json(order("COMPLETED", "28.00", "PENDING")) };
    expect(await finishPayPalOrder("ORDER1")).toBe("pending");
    answers[CAPTURE] = () => json({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: "INSTRUMENT_DECLINED" }] }, 422);
    expect(await finishPayPalOrder("ORDER1")).toBe("declined");
    answers = { [GET]: () => json(order("CREATED")) };
    expect(await finishPayPalOrder("ORDER1")).toBe("open");
    expect(recordOnlinePayment).not.toHaveBeenCalled();
  });
  it("tells staff when money arrived that can't be placed", async () => {
    answers = { [GET]: () => json(order("COMPLETED", "28.00", "COMPLETED")) };
    recordOnlinePayment.mockRejectedValue(new InvoiceError("voided"));
    await expect(finishPayPalOrder("ORDER1")).rejects.toThrow("voided");
    expect(alertStaff).toHaveBeenCalledOnce();
  });
});

describe("sending a payout", () => {
  const send = () => paypalProvider.send({ payoutRequestId: "req-1", amountCents: 1234, currency: "USD", destination: "jo@example.com", reference: "traivr_payout_req-1" });
  const PAY = "POST /v1/payments/payouts";
  it("sends the right amount under a name PayPal won't accept twice", async () => {
    answers = { [PAY]: () => json({ batch_header: { payout_batch_id: "B1" } }, 201) };
    expect(await send()).toEqual({ ok: "pending", providerReference: "B1", mocked: false });
    const body = JSON.parse(calls[0]!.body);
    expect(body.sender_batch_header.sender_batch_id).toBe("traivr_payout_req-1");
    expect(body.items).toEqual([expect.objectContaining({ receiver: "jo@example.com", amount: { currency: "USD", value: "12.34" } })]);
  });
  it("holds it, rather than failing it, when PayPal may have sent it", async () => {
    answers = { [PAY]: () => { throw new Error("timeout"); } };
    expect((await send()).ok).toBe("unsure");
    answers = { [PAY]: () => json({ name: "INTERNAL_SERVER_ERROR" }, 500) };
    expect((await send()).ok).toBe("unsure");
    answers = { [PAY]: () => json({ name: "USER_BUSINESS_ERROR", message: "A batch with this sender_batch_id already exists." }, 400) };
    expect((await send()).ok).toBe("unsure");
  });
  it("keeps it in the queue when our own account is the problem", async () => {
    answers = { [PAY]: () => json({ name: "AUTHORIZATION_ERROR", message: "Not allowed" }, 403) };
    expect((await send()).ok).toBe("held");
  });
});

describe("PayPal basics", () => {
  it("ignores test-mode keys on the public site", () => {
    expect(paypalReady()).toBe(true);
    process.env.PAYPAL_ENVIRONMENT = "sandbox";
    expect(paypalReady()).toBe(true);
    process.env.VERCEL_ENV = "production";
    expect(paypalReady()).toBe(false);
  });
  it("converts money exactly, and only dollars", () => {
    for (const cents of [1, 99, 1005, 2800, 123456789]) expect(fromPayPalAmount(toPayPalAmount(cents))).toBe(cents);
    expect(fromPayPalAmount({ currency_code: "KES", value: "28.00" })).toBeNull();
    expect(fromPayPalAmount({ currency_code: "USD", value: "1e3" })).toBeNull();
  });
  it("sends a message back to be checked exactly as it came", async () => {
    answers = { "POST /v1/notifications/verify-webhook-signature": () => json({ verification_status: "FAILURE" }) };
    const raw = '{ "id":"E1",  "amount":1.10 }';
    expect(await paypalMessageIsReal(raw, new Headers())).toBe(false);
    expect(calls).toHaveLength(0);
    expect(await paypalMessageIsReal(raw, new Headers({ "paypal-transmission-id": "a", "paypal-transmission-sig": "b" }))).toBe(false);
    expect(calls[0]!.body.endsWith(`"webhook_event":${raw}}`)).toBe(true);
    expect(JSON.parse(calls[0]!.body).webhook_id).toBe("WH1");
  });
});
