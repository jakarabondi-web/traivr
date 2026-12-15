import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ReviewDesk } from "@/components/admin/identity/review-desk";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { ISSUING_COUNTRIES } from "@/lib/identity/review/countries";
import { livenessTurns } from "@/lib/identity/review/liveness";
import type { Precheck } from "@/lib/identity/review/triage";
import { selfieCode } from "@/lib/identity/selfie-code";
import { can } from "@/lib/permissions/can";
import { identityDocumentName } from "@/lib/identity/review/documents";
import { openDetails } from "@/server/services/identity-precheck";
import { pendingManualReviews } from "@/server/services/manual-identity-review";

export const metadata: Metadata = { title: "Review ID" };

export default async function IdentityReviewPage({ params }: { params: Promise<{ userId: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!can(session.user.roles, "trainer.approve")) redirect("/admin/dashboard");

  const { userId } = await params;
  const queue = await pendingManualReviews();
  const position = queue.findIndex((v) => v.userId === userId);
  const record = queue[position];
  // Already decided, or never submitted.
  if (!record) redirect("/admin/identity");

  const profile = await prisma.trainerProfile.findUnique({ where: { userId }, select: { country: true } });

  return (
    <div className="space-y-5">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/admin/identity"><ArrowLeft className="size-4" /> All ID checks</Link>
      </Button>
      <PageHeader
        title={`${record.user.firstName} ${record.user.lastName}`}
        description={`${position + 1} of ${queue.length} waiting${record.attempts > 1 ? ` · Attempt ${record.attempts}` : ""}${profile?.country ? ` · Says they live in ${profile.country}` : ""}`}
      />
      <ReviewDesk
        key={`${userId}-${record.attempts}`}
        userId={userId}
        name={`${record.user.firstName} ${record.user.lastName}`}
        code={selfieCode(userId, record.attempts - 1)}
        documentUrl={record.documentAssetId ? `/api/admin/identity-image/${record.documentAssetId}` : null}
        documentBackUrl={record.documentBackAssetId ? `/api/admin/identity-image/${record.documentBackAssetId}` : null}
        documentName={identityDocumentName(record.documentType)}
        selfieUrl={record.selfieAssetId ? `/api/admin/identity-image/${record.selfieAssetId}` : null}
        turnFrames={record.livenessAssetIds.map((id, i) => ({
          url: `/api/admin/identity-image/${id}`,
          turn: livenessTurns(userId, record.attempts - 1)[i] ?? "left",
        }))}
        countries={ISSUING_COUNTRIES}
        details={openDetails(record.submittedDetails)}
        prepared={
          record.precheck
            ? {
                precheck: record.precheck as unknown as Precheck,
                documentFaceUrl: record.documentFaceAssetId ? `/api/admin/identity-image/${record.documentFaceAssetId}` : null,
                selfieFaceUrl: record.selfieFaceAssetId ? `/api/admin/identity-image/${record.selfieFaceAssetId}` : null,
              }
            : null
        }
      />
    </div>
  );
}
