import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { can } from "@/lib/permissions/can";
import { readCv } from "@/server/services/trainer-cv";

/** Downloads an applicant's CV for the people who decide applications. Everyone else gets the same 404. */
export async function GET(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const session = await auth();
  if (!session?.user || !can(session.user.roles, "trainer.approve")) return notFound();

  const { userId } = await params;
  const cv = await readCv(userId);
  if (!cv) return notFound();
  await prisma.auditLog.create({ data: { actorId: session.user.id, action: "application.cv_opened", entityType: "User", entityId: userId } });

  return new NextResponse(new Uint8Array(cv.body), {
    headers: {
      "Content-Type": cv.contentType,
      // Always a download: a file a stranger sent us never opens inside the site.
      "Content-Disposition": `attachment; filename="${cv.name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
