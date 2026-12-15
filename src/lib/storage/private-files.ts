import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { prisma } from "@/lib/db/prisma";
import { deletePrivateFile, isStorageConfigured, readPrivateObject, uploadPrivateFile } from "@/lib/storage/s3";

/**
 * Where identity photos wait for review.
 *
 * Uses the S3 bucket when one is configured; otherwise the app's own
 * database, AES-256-GCM encrypted, so manual review works without another
 * account. Files are small (photos are shrunk in the browser) and deleted the
 * moment a decision is recorded, which is what makes a database reasonable
 * here. Do not use this for anything large or long-lived.
 *
 * `FileAsset.bucket` records which store holds a file, so adding a bucket
 * later doesn't strand photos already waiting.
 */
export const DATABASE_BUCKET = "database";

function key(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set to store private files.");
  return createHash("sha256").update(`private-files:${secret}`).digest();
}

export function isPrivateStorageAvailable(): boolean {
  return isStorageConfigured() || Boolean(process.env.AUTH_SECRET);
}

export function currentBucket(): string {
  return isStorageConfigured() ? process.env.STORAGE_BUCKET! : DATABASE_BUCKET;
}

export function encryptBytes(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decryptBytes(stored: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key(), stored.subarray(0, 12));
  decipher.setAuthTag(stored.subarray(12, 28));
  return Buffer.concat([decipher.update(stored.subarray(28)), decipher.final()]);
}

export async function storePrivateFile(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
  if (isStorageConfigured()) return uploadPrivateFile(params);
  await prisma.privateFile.create({ data: { key: params.key, data: new Uint8Array(encryptBytes(params.body)) } });
}

export async function removePrivateFile(asset: { bucket: string; key: string }): Promise<void> {
  if (asset.bucket !== DATABASE_BUCKET) return deletePrivateFile(asset.key);
  await prisma.privateFile.deleteMany({ where: { key: asset.key } });
}

export async function readPrivateFile(asset: { bucket: string; key: string }): Promise<Buffer | null> {
  if (asset.bucket !== DATABASE_BUCKET) return readPrivateObject(asset.key);
  const row = await prisma.privateFile.findUnique({ where: { key: asset.key } });
  return row ? decryptBytes(Buffer.from(row.data)) : null;
}
