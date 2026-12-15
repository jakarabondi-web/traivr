import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { can } from "@/lib/permissions/can";
import { readPrivateFile } from "@/lib/storage/private-files";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Streams one identity photo to a reviewer. Everyone else gets the same 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

  const session = await auth();
  if (!session?.user || !can(session.user.roles, "trainer.approve")) return notFound();

  const { id } = await params;
  // Only photos attached to a submission still waiting for a decision.
  const pending = await prisma.identityVerification.findFirst({
    where: { status: "PENDING", provider: "manual", OR: [{ documentAssetId: id }, { selfieAssetId: id }, { documentBackAssetId: id }, { documentFaceAssetId: id }, { selfieFaceAssetId: id }, { livenessAssetIds: { has: id } }] },
    select: { id: true },
  });
  const asset = pending ? await prisma.fileAsset.findUnique({ where: { id } }) : null;
  if (!asset || !IMAGE_TYPES.has(asset.contentType ?? "")) return notFound();

  const body = await readPrivateFile(asset);
  if (!body) return notFound();

  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": asset.contentType!,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
