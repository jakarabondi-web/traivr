import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions/can";
import { reviewView } from "@/server/services/review-view";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { ReviewWorkspace } from "@/components/tasks/review-workspace";

export const metadata: Metadata = { title: "Review submission" };

export default async function StaffReviewSubmissionPage({ params }: { params: Promise<{ submissionId: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!can(session.user.roles, "task.review")) redirect("/403");
  const view = await reviewView((await params).submissionId, session.user.id);
  if (!view) notFound();

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild><Link href="/admin/reviews/work"><ArrowLeft className="size-4" /> All work to review</Link></Button>
      <PageHeader title={view.title} description={view.description} />
      <ReviewWorkspace submission={view.submission} staff />
    </div>
  );
}
