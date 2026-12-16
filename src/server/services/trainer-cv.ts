import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/db/prisma";
import { currentBucket, readPrivateFile, removePrivateFile, storePrivateFile } from "@/lib/storage/private-files";
import { CV_MAX_BYTES, cvName, cvType } from "@/lib/utils/cv-file";

export class CvError extends Error {}

export type CheckedCv = { body: Buffer; contentType: string; name: string };

/** Checks an uploaded CV without saving it. Null when none was attached. */
export async function checkCv(file: FormDataEntryValue | null): Promise<CheckedCv | null> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > CV_MAX_BYTES) throw new CvError("Your CV is too big. Keep it under 3 MB.");
  const body = Buffer.from(await file.arrayBuffer());
  const type = cvType(body, file.name);
  if (!type) throw new CvError("Attach your CV as a PDF or Word file.");
  return { body, contentType: type.contentType, name: cvName(file.name, type.extension) };
}

/** Saves a CV, encrypted, in place of any earlier one. The trainer profile must exist. */
export async function saveCv(userId: string, cv: CheckedCv): Promise<void> {
  const before = await prisma.trainerProfile.findUniqueOrThrow({ where: { userId }, select: { cvAssetId: true } });
  const key = `cv/${userId}/${randomUUID()}`;
  await storePrivateFile({ key, body: cv.body, contentType: cv.contentType });
  const asset = await prisma.fileAsset.create({ data: { ownerId: userId, bucket: currentBucket(), key, contentType: cv.contentType, sizeBytes: cv.body.length } });
  await prisma.trainerProfile.update({ where: { userId }, data: { cvAssetId: asset.id, cvName: cv.name } });
  if (before.cvAssetId) await deleteAsset(before.cvAssetId);
}

export async function readCv(userId: string) {
  const profile = await prisma.trainerProfile.findUnique({ where: { userId }, select: { cvAssetId: true, cvName: true } });
  const asset = profile?.cvAssetId ? await prisma.fileAsset.findUnique({ where: { id: profile.cvAssetId } }) : null;
  const body = asset ? await readPrivateFile(asset) : null;
  return asset && body ? { body, contentType: asset.contentType ?? "application/octet-stream", name: profile!.cvName ?? "CV" } : null;
}

async function deleteAsset(id: string) {
  const asset = await prisma.fileAsset.findUnique({ where: { id } });
  if (!asset) return;
  await removePrivateFile(asset);
  await prisma.fileAsset.delete({ where: { id } });
}

/** Deletes CVs of people we turned down before `cutoff`. */
export async function deleteRejectedCvs(cutoff: Date): Promise<number> {
  const profiles = await prisma.trainerProfile.findMany({
    where: { cvAssetId: { not: null }, user: { application: { status: "REJECTED", decidedAt: { lt: cutoff } } } },
    select: { id: true, cvAssetId: true },
    take: 200,
  });
  for (const p of profiles) {
    await deleteAsset(p.cvAssetId!);
    await prisma.trainerProfile.update({ where: { id: p.id }, data: { cvAssetId: null, cvName: null } });
  }
  return profiles.length;
}
