import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions/can";
import { getReviewQueue } from "@/server/services/reviews";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Review work" };

/** The same queue reviewers work from, for staff with the right to review. */
export default async function StaffReviewPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!can(session.user.roles, "task.review")) redirect("/403");
  const [{ done }, queue] = await Promise.all([searchParams, getReviewQueue(session.user.id)]);

  return (
    <div className="space-y-6">
      <PageHeader title="Review work" description="Finished tasks waiting for a decision, oldest first." />
      {done ? <p role="status" className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm"><CheckCircle2 className="size-4 text-success" /> Review saved.</p> : null}
      <Card>
        <CardContent className="divide-y divide-border py-2">
          {queue.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing to review" description="New work appears here as trainers finish it." /> : null}
          {queue.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium">{s.task.project.name}</p>
                <p className="text-xs text-muted-foreground">{s.task.project.taskType.replace(/_/g, " ").toLowerCase()} · {s.submittedAt.toLocaleString()}{s.version > 1 ? ` · version ${s.version}` : ""}</p>
              </div>
              <Button variant="violet" asChild><Link href={`/admin/reviews/work/${s.id}`}>Review</Link></Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
