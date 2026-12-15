import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.AUTH_SECRET ??= "test-only-secret";

const findUnique = vi.fn();
const findMany = vi.fn();
const updateMany = vi.fn();
const flagCreate = vi.fn();
const flagFind = vi.fn();
const assetDelete = vi.fn();
const auditCreate = vi.fn();
const removePrivateFile = vi.fn();

const db = {
  identityVerification: { findUnique, findMany, updateMany },
  fileAsset: {
    findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => ({ id, bucket: "database", key: `k${id}` })),
    deleteMany: assetDelete,
  },
  riskFlag: { create: flagCreate, findFirst: flagFind },
  auditLog: { create: auditCreate },
  notification: { create: vi.fn() },
};
vi.mock("@/lib/db/prisma", () => ({ prisma: { ...db, $transaction: (cb: (tx: unknown) => unknown) => cb(db) } }));
vi.mock("@/lib/storage/private-files", () => ({ removePrivateFile: (...a: unknown[]) => removePrivateFile(...a) }));

const { decideManualIdentity } = await import("@/server/services/manual-identity-review");

const base = {
  userId: "u", reviewerId: "admin", approve: true, notes: "ok", country: "KE", documentNumber: "23456789",
  documentExpires: null as string | null, tool: { face: "alike" as const, distance: 0.4 },
};

beforeEach(() => {
  for (const m of [findUnique, findMany, updateMany, flagCreate, flagFind, assetDelete, auditCreate, removePrivateFile]) m.mockReset();
  findUnique.mockResolvedValue({ provider: "manual", status: "PENDING", documentAssetId: "d", documentBackAssetId: "b", selfieAssetId: "s", livenessAssetIds: [], submittedAt: new Date() });
  findMany.mockResolvedValue([]);
  updateMany.mockResolvedValue({ count: 1 });
  flagFind.mockResolvedValue(null);
  removePrivateFile.mockResolvedValue(undefined);
});

const saved = () => updateMany.mock.calls[0]![0].data as Record<string, unknown>;

describe("decideManualIdentity", () => {
  it("approves, keeps only a hash of the number, and deletes every photo", async () => {
    await decideManualIdentity(base);
    expect(saved()).toMatchObject({ status: "VERIFIED", documentAssetId: null, selfieAssetId: null, documentBackAssetId: null });
    expect(JSON.stringify(saved())).not.toContain("23456789");
    expect(JSON.stringify(auditCreate.mock.calls)).not.toContain("23456789");
    expect(removePrivateFile.mock.calls.map(([f]) => f.key).sort()).toEqual(["kb", "kd", "ks"]);
  });

  it("refuses an expired ID", async () => {
    await expect(decideManualIdentity({ ...base, documentExpires: "2020-01-01" })).rejects.toThrow(/expired/);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("ends the verification when the ID does, if sooner than a year", async () => {
    const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    await decideManualIdentity({ ...base, documentExpires: soon });
    expect((saved().expiresAt as Date).toISOString().slice(0, 10)).toBe(soon);
  });

  it("refuses an ID already verified on another account, and flags it", async () => {
    findMany.mockResolvedValue([{ userId: "other", status: "VERIFIED", user: { firstName: "A", lastName: "B" } }]);
    await expect(decideManualIdentity(base)).rejects.toThrow(/already verified on A B/);
    expect(flagCreate).toHaveBeenCalledOnce();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("needs the ID number to approve but not to reject", async () => {
    await expect(decideManualIdentity({ ...base, documentNumber: null })).rejects.toThrow(/ID number/);
    await decideManualIdentity({ ...base, approve: false, documentNumber: null, country: null, notes: "Too blurry to read." });
    expect(saved()).toMatchObject({ status: "FAILED", notes: "Too blurry to read." });
  });

  it("stops the second of two reviewers", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await expect(decideManualIdentity(base)).rejects.toThrow(/already been decided/);
    expect(removePrivateFile).not.toHaveBeenCalled();
  });

  it("doesn't let reviewers approve themselves on a deployed build", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(decideManualIdentity({ ...base, reviewerId: "u" })).rejects.toThrow(/your own ID/);
    vi.unstubAllEnvs();
  });
});
