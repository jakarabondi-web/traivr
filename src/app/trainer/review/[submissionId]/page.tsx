import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { auth } from "@/lib/auth";
import { requireApprovedTrainer } from "@/server/services/trainer-gate";
import { can } from "@/lib/permissions/can";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { reviewView } from "@/server/services/review-view";
import { ReviewWorkspace } from "@/components/tasks/review-workspace";

export const metadata: Metadata = { title: "Review submission" };

export default async function ReviewSubmissionPage({
  params,
}: { params: Promise<{ submissionId: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  await requireApprovedTrainer(session.user.id);
  if (!can(session.user.roles, "task.review")) redirect("/trainer/review");

  const { submissionId } = await params;

  const view = await reviewView(submissionId, session.user.id);
  if (!view) notFound();

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/trainer/review"><ArrowLeft className="size-4" /> Review queue</Link>
      </Button>
      <PageHeader
        title={view.title}
        description={view.description}
      />
      <ReviewWorkspace submission={view.submission} />
    </div>
  );
}
