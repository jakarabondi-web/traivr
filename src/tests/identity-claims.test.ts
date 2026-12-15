import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
const findFirst = vi.fn();
const findUnique = vi.fn();
const updateMany = vi.fn();
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    identityVerification: { findMany, findFirst, findUnique, updateMany },
    user: { findUnique: async () => ({ firstName: "Ann", lastName: "Other" }) },
  },
}));
vi.mock("@/lib/storage/private-files", () => ({ removePrivateFile: vi.fn() }));

const { activeClaim, claimNextReady, claimReview, idReuse } = await import("@/server/services/manual-identity-review");

beforeEach(() => {
  for (const m of [findMany, findFirst, findUnique, updateMany]) m.mockReset();
  findMany.mockResolvedValue([]);
});

describe("claims", () => {
  it("lapse, so an abandoned review frees itself", () => {
    expect(activeClaim({ claimedBy: "a", claimedAt: new Date() })).toBe("a");
    expect(activeClaim({ claimedBy: "a", claimedAt: new Date(Date.now() - 11 * 60_000) })).toBeNull();
  });
  it("says who has it when already taken", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    findUnique.mockResolvedValue({ claimedBy: "other", status: "PENDING" });
    expect(await claimReview("u", "me")).toEqual({ ok: false, by: "Ann Other" });
  });
});

describe("idReuse", () => {
  it("reports the most serious other use and ignores the person's own record", async () => {
    findMany.mockResolvedValue([
      { userId: "a", status: "PENDING", documentNumberHash: "h" },
      { userId: "b", status: "FAILED", documentNumberHash: "h" },
      { userId: "c", status: "VERIFIED", documentNumberHash: "h" },
      { userId: "solo", status: "PENDING", documentNumberHash: "x" },
    ]);
    const reuse = await idReuse([{ userId: "a", documentNumberHash: "h" }, { userId: "solo", documentNumberHash: "x" }]);
    expect(reuse.get("a")).toBe("VERIFIED");
    expect(reuse.has("solo")).toBe(false);
  });
});

describe("claimNextReady", () => {
  it("drops one whose ID turned up elsewhere and moves on", async () => {
    findFirst.mockResolvedValueOnce({ userId: "a", documentNumberHash: "h" }).mockResolvedValueOnce(null);
    findMany.mockResolvedValue([{ userId: "b", status: "VERIFIED", documentNumberHash: "h" }]);
    updateMany.mockResolvedValue({ count: 1 });
    expect(await claimNextReady("me", [])).toBeNull();
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { triage: "PROBLEM" } }));
  });
});
