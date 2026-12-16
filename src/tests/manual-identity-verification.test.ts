import { describe, expect, it, vi, beforeEach } from "vitest";

const identityVerificationFindUnique = vi.fn();
const fileAssetCreate = vi.fn();
const fileAssetFindMany = vi.fn();
const consentRecordCreate = vi.fn();
const identityVerificationUpsert = vi.fn();
const auditLogCreate = vi.fn();
const transaction = vi.fn();

const isStorageConfigured = vi.fn();
const uploadPrivateFile = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    identityVerification: {
      findUnique: (...a: unknown[]) => identityVerificationFindUnique(...a),
      upsert: (...a: unknown[]) => identityVerificationUpsert(...a),
    },
    fileAsset: {
      create: (...a: unknown[]) => fileAssetCreate(...a),
      findMany: (...a: unknown[]) => fileAssetFindMany(...a),
    },
    consentRecord: { create: (...a: unknown[]) => consentRecordCreate(...a) },
    auditLog: { create: (...a: unknown[]) => auditLogCreate(...a) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

vi.mock("@/lib/storage/s3", () => ({
  isStorageConfigured: (...a: unknown[]) => isStorageConfigured(...a),
  uploadPrivateFile: (...a: unknown[]) => uploadPrivateFile(...a),
  StorageError: class StorageError extends Error {},
}));

const analyseFaces = vi.fn();
const readDocument = vi.fn();
vi.mock("@/server/services/identity-engine", () => ({
  analyseFaces: (...a: unknown[]) => analyseFaces(...a),
  readDocument: (...a: unknown[]) => readDocument(...a),
}));

const { submitManualVerification, ManualVerificationError } = await import(
  "@/server/services/manual-identity-verification"
);

function makeFile(name: string, type: string, sizeBytes: number): File {
  const bytes = new Uint8Array(sizeBytes);
  bytes.set([0xff, 0xd8, 0xff]);
  return new File([bytes], name, { type });
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("AUTH_SECRET", "test-only-secret");
  analyseFaces.mockReset().mockResolvedValue(goodFaces);
  readDocument.mockReset().mockResolvedValue({ text: "REPUBLIC OF KENYA", fields: { country: "KE", number: "23456789", expires: null, noExpiry: false } });
  identityVerificationFindUnique.mockReset().mockResolvedValue(null);
  fileAssetCreate.mockReset().mockImplementation(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: `asset-${data.key}`, ...data })
  );
  fileAssetFindMany.mockReset().mockResolvedValue([]);
  consentRecordCreate.mockReset().mockResolvedValue({});
  identityVerificationUpsert.mockReset().mockResolvedValue({});
  auditLogCreate.mockReset().mockResolvedValue({});
  transaction.mockReset().mockImplementation(async (cb: (tx: unknown) => unknown) =>
    cb({
      fileAsset: { create: fileAssetCreate },
      consentRecord: { create: consentRecordCreate },
      identityVerification: { upsert: identityVerificationUpsert },
      auditLog: { create: auditLogCreate },
    })
  );
  isStorageConfigured.mockReset().mockReturnValue(true);
  uploadPrivateFile.mockReset().mockResolvedValue(undefined);
  process.env.STORAGE_BUCKET = "test-bucket";
});

const baseParams = {
  userId: "user-1",
  consentVersion: "manual-v5",
  note: null as string | null,
  sendAnyway: false,
  turnFiles: [],
  documentBackFile: null,
  documentScanned: false,
};

const clear = { blurry: false, dark: false, bright: false };
const goodFaces = {
  documentRotation: 0, documentFaces: 1, selfieFaces: 1, distance: 0.3,
  documentFace: Buffer.from("a"), selfieFace: Buffer.from("b"), documentQuality: clear, selfieQuality: clear, turnsConfirmed: null,
};

describe("submitManualVerification", () => {
  it("refuses when no storage is available", async () => {
    isStorageConfigured.mockReturnValue(false);
    vi.stubEnv("AUTH_SECRET", "");

    await expect(
      submitManualVerification({
        ...baseParams,
        documentFile: makeFile("id.jpg", "image/jpeg", 1000),
        selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
      })
    ).rejects.toThrow(ManualVerificationError);
    expect(uploadPrivateFile).not.toHaveBeenCalled();
  });

  it("refuses when already verified", async () => {
    identityVerificationFindUnique.mockResolvedValue({ status: "VERIFIED", attempts: 0 });

    await expect(
      submitManualVerification({
        ...baseParams,
        documentFile: makeFile("id.jpg", "image/jpeg", 1000),
        selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
      })
    ).rejects.toThrow(/already verified/i);
  });

  it("refuses a second submission while one is waiting", async () => {
    identityVerificationFindUnique.mockResolvedValue({ status: "PENDING", provider: "manual", attempts: 1 });
    await expect(
      submitManualVerification({
        ...baseParams,
        documentFile: makeFile("id.jpg", "image/jpeg", 1000),
        selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
      })
    ).rejects.toThrow(/already with our team/);
    expect(uploadPrivateFile).not.toHaveBeenCalled();
  });

  it("rejects a file that only claims to be an image", async () => {
    await expect(
      submitManualVerification({
        ...baseParams,
        documentFile: new File(["<html>"], "id.jpg", { type: "image/jpeg" }),
        selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
      })
    ).rejects.toThrow(/readable image/);
    expect(uploadPrivateFile).not.toHaveBeenCalled();
  });

  it("refuses past the attempt limit", async () => {
    identityVerificationFindUnique.mockResolvedValue({ status: "PENDING", attempts: 3 });

    await expect(
      submitManualVerification({
        ...baseParams,
        documentFile: makeFile("id.jpg", "image/jpeg", 1000),
        selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
      })
    ).rejects.toThrow(/maximum number/i);
  });

  it("rejects a non-image file type", async () => {
    await expect(
      submitManualVerification({
        ...baseParams,
        documentFile: makeFile("id.pdf", "application/pdf", 1000),
        selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
      })
    ).rejects.toThrow(/JPEG, PNG, or WebP/);
  });

  it("rejects a file over the size limit", async () => {
    await expect(
      submitManualVerification({
        ...baseParams,
        documentFile: makeFile("id.jpg", "image/jpeg", 9 * 1024 * 1024),
        selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
      })
    ).rejects.toThrow(/too large/);
  });

  it("uploads both files and upserts a PENDING manual verification on success", async () => {
    await submitManualVerification({
      ...baseParams,
      documentFile: makeFile("id.jpg", "image/jpeg", 1000),
      selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
    });

    expect(uploadPrivateFile).toHaveBeenCalledTimes(2);
    expect(identityVerificationUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1" },
        create: expect.objectContaining({ status: "PENDING", provider: "manual" }),
      })
    );
    expect(consentRecordCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: "user-1", type: "biometric_identity_verification" }) })
    );
  });
});

describe("photo check before accepting", () => {
  const files = () => ({
    documentFile: makeFile("id.jpg", "image/jpeg", 1000),
    selfieFile: makeFile("selfie.jpg", "image/jpeg", 1000),
  });

  it("asks for a retake, and stores nothing", async () => {
    analyseFaces.mockResolvedValue({ ...goodFaces, selfieFace: null, selfieFaces: 0 });
    const result = await submitManualVerification({ ...baseParams, ...files() });
    expect(result).toMatchObject({ status: "retake", advice: [expect.stringMatching(/selfie/)] });
    expect(uploadPrivateFile).not.toHaveBeenCalled();
  });

  it("doesn't repeat what the camera already told them about the ID", async () => {
    analyseFaces.mockResolvedValue({ ...goodFaces, documentFace: null, documentFaces: 0 });
    expect((await submitManualVerification({ ...baseParams, ...files() })).status).toBe("retake");
    expect((await submitManualVerification({ ...baseParams, ...files(), idFaceTried: true })).status).toBe("submitted");
  });

  it("never locks anyone out: the same photos can be sent anyway", async () => {
    analyseFaces.mockResolvedValue({ ...goodFaces, selfieFace: null, selfieFaces: 0 });
    const result = await submitManualVerification({ ...baseParams, ...files(), sendAnyway: true });
    expect(result.status).toBe("submitted");
  });

  it("still accepts photos when the check itself is broken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    analyseFaces.mockRejectedValue(new Error("engine down"));
    expect((await submitManualVerification({ ...baseParams, ...files() })).status).toBe("submitted");
  });

  it("asks again when the head turns don't check out", async () => {
    analyseFaces.mockResolvedValue({ ...goodFaces, turnsConfirmed: false });
    const turnFiles = [makeFile("a.jpg", "image/jpeg", 900), makeFile("b.jpg", "image/jpeg", 900)];
    const result = await submitManualVerification({ ...baseParams, ...files(), turnFiles });
    expect(result).toMatchObject({ status: "retake", advice: [expect.stringMatching(/head turns/)] });
    expect(analyseFaces.mock.calls[0]![2].turns.map((t: { turn: string }) => t.turn).sort()).toEqual(["left", "right"]);
  });

  it("refuses a live scan with a turn missing", async () => {
    await expect(
      submitManualVerification({ ...baseParams, ...files(), turnFiles: [makeFile("a.jpg", "image/jpeg", 900)] })
    ).rejects.toThrow(/didn't finish/);
  });

  it("keeps the back of the ID, and records how each part was captured", async () => {
    const turnFiles = [makeFile("a.jpg", "image/jpeg", 900), makeFile("b.jpg", "image/jpeg", 900)];
    const saved = () => identityVerificationUpsert.mock.calls.at(-1)![0].create;
    await submitManualVerification({ ...baseParams, ...files(), turnFiles, documentScanned: true, documentBackFile: makeFile("back.jpg", "image/jpeg", 900) });
    expect(uploadPrivateFile).toHaveBeenCalledTimes(5);
    expect(saved()).toMatchObject({ captureMethod: "LIVE", documentType: "NATIONAL_ID" });
    expect(saved().documentBackAssetId).toBeTruthy();
    await submitManualVerification({ ...baseParams, ...files(), turnFiles });
    expect(saved()).toMatchObject({ captureMethod: "LIVE_FACE", documentBackAssetId: null });
    // Claiming a scanned ID doesn't count without the face scan.
    await submitManualVerification({ ...baseParams, ...files(), documentScanned: true });
    expect(saved().captureMethod).toBe("UPLOAD");
  });

  it("stores the ID number only encrypted or hashed", async () => {
    await submitManualVerification({ ...baseParams, ...files() });
    expect(JSON.stringify(identityVerificationUpsert.mock.calls)).not.toContain("23456789");
    expect(identityVerificationUpsert.mock.calls[0]![0].create.documentNumberHash).toBeTruthy();
  });

  it("uses our sealed reading of this photo, and ignores one made for another", async () => {
    const { photoPrint, sealReading } = await import("@/lib/identity/handoff");
    const f = files();
    const reading = { userId: "user-1", photo: photoPrint(Buffer.from(await f.documentFile.arrayBuffer())), country: "UG", number: "CM900", expires: null, noExpiry: true, kind: "DRIVERS_LICENCE" };
    const kind = () => identityVerificationUpsert.mock.calls.at(-1)![0].create.documentType;
    await submitManualVerification({ ...baseParams, ...f, note: sealReading(reading) });
    expect(kind()).toBe("DRIVERS_LICENCE");
    expect(readDocument).not.toHaveBeenCalled();
    for (const wrong of [{ photo: "other" }, { userId: "someone-else" }]) {
      await submitManualVerification({ ...baseParams, ...f, note: sealReading({ ...reading, ...wrong }) });
      expect(kind()).toBe("NATIONAL_ID");
    }
    await submitManualVerification({ ...baseParams, ...f, note: "made-up" });
    expect(readDocument).toHaveBeenCalledTimes(3);
  });

  it("still goes to a person when nothing on the ID can be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    readDocument.mockRejectedValue(new Error("reader down"));
    expect((await submitManualVerification({ ...baseParams, ...files() })).status).toBe("submitted");
    expect(identityVerificationUpsert.mock.calls[0]![0].create).toMatchObject({ documentNumberHash: null, documentType: null });
  });
});

describe("photo encryption", () => {
  it("round-trips and never stores the photo in the clear", async () => {
    vi.stubEnv("AUTH_SECRET", "test-secret");
    const { encryptBytes, decryptBytes } = await import("@/lib/storage/private-files");
    const photo = Buffer.from("not really a photo, but recognisable");
    const stored = encryptBytes(photo);
    expect(stored.includes(photo)).toBe(false);
    expect(decryptBytes(stored).equals(photo)).toBe(true);
    stored[40] ^= 1;
    expect(() => decryptBytes(stored)).toThrow();
  });
});
