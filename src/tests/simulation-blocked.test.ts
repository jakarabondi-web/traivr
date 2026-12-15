import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const identityFindUnique = vi.fn();
const identityUpdate = vi.fn();
const payoutFindUnique = vi.fn();
const payoutUpdate = vi.fn();
const transaction = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    identityVerification: {
      findUnique: (...a: unknown[]) => identityFindUnique(...a),
      update: (...a: unknown[]) => identityUpdate(...a),
      upsert: vi.fn(),
    },
    consentRecord: { create: vi.fn() },
    auditLog: { create: vi.fn() },
    payoutRequest: {
      findUnique: (...a: unknown[]) => payoutFindUnique(...a),
      update: (...a: unknown[]) => payoutUpdate(...a),
    },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

const { startVerification, syncVerificationDecision } = await import("@/server/services/identity-verification");
const { processPayoutRequest } = await import("@/server/services/payouts");
const { effectiveIdentityStatus } = await import("@/lib/simulation");

const start = () =>
  startVerification({ userId: "u", email: "a@b.c", returnUrl: "https://x", consentVersion: "v1" });

beforeEach(() => {
  for (const m of [identityFindUnique, identityUpdate, payoutFindUnique, payoutUpdate, transaction]) m.mockReset();
  for (const k of ["PERSONA_API_KEY", "PERSONA_TEMPLATE_ID", "STRIPE_SECRET_KEY", "MPESA_CONSUMER_KEY"]) vi.stubEnv(k, "");
});
afterEach(() => vi.unstubAllEnvs());

describe("production builds never simulate", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "production"));

  it("refuses to start identity verification without a provider", async () => {
    await expect(start()).rejects.toThrow(/isn't available yet/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuses to record a decision for a simulated session", async () => {
    identityFindUnique.mockResolvedValue({ id: "i", providerRef: "mock_inq_0", status: "PENDING" });
    await expect(syncVerificationDecision("u")).rejects.toThrow(/isn't available yet/);
    expect(identityUpdate).not.toHaveBeenCalled();
  });

  it("does not honour a verified result the simulator recorded", () => {
    expect(effectiveIdentityStatus({ status: "VERIFIED", providerRef: "mock_inq_0" })).toBe("NOT_STARTED");
    expect(effectiveIdentityStatus({ status: "VERIFIED", providerRef: "inq_real" })).toBe("VERIFIED");
    expect(effectiveIdentityStatus({ status: "VERIFIED", providerRef: null })).toBe("VERIFIED");
  });

  it.each(["STRIPE_CONNECT", "MPESA"])("leaves an unconnected %s payout queued", async (provider) => {
    payoutFindUnique.mockResolvedValue({ id: "p", status: "REQUESTED", provider, amountCents: 100, paymentAccount: {} });
    await expect(processPayoutRequest({ payoutRequestId: "p", actorId: "a" })).rejects.toThrow(/isn't connected/);
    expect(payoutUpdate).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("development", () => {
  it("still simulates identity sessions", async () => {
    identityFindUnique.mockResolvedValue(null);
    await expect(start()).resolves.toMatchObject({ mocked: true });
  });
});
