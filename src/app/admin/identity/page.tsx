import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, ScanFace } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { can } from "@/lib/permissions/can";
import { pendingManualReviews } from "@/server/services/manual-identity-review";

export const metadata: Metadata = { title: "ID checks" };

function waited(since: Date | null, now: Date): string {
  if (!since) return "—";
  const hours = Math.floor((now.getTime() - since.getTime()) / 3_600_000);
  if (hours < 1) return "under an hour";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${Math.floor(hours / 24)} days`;
}

export default async function IdentityQueuePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!can(session.user.roles, "trainer.approve")) redirect("/admin/dashboard");

  const now = new Date();
  const [queue, recent] = await Promise.all([
    pendingManualReviews(),
    prisma.identityVerification.findMany({
      where: { provider: "manual", status: { in: ["VERIFIED", "FAILED"] }, reviewedAt: { not: null } },
      orderBy: { reviewedAt: "desc" },
      take: 10,
      include: { user: { select: { firstName: true, lastName: true } } },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="ID checks" description="Compare each trainer's ID with their selfie. Longest wait first." />

      <Card>
        <CardHeader><CardTitle className="text-base">Waiting ({queue.length})</CardTitle></CardHeader>
        <CardContent className="pb-6">
          {queue.length === 0 ? (
            <EmptyState icon={ScanFace} title="No ID checks waiting" description="New photo submissions appear here." />
          ) : (
            <ul className="divide-y divide-border">
              {queue.map((v) => (
                <li key={v.id}>
                  <Link href={`/admin/identity/${v.userId}`} className="flex min-h-14 items-center justify-between gap-3 py-3 hover:bg-muted/40">
                    <span className="min-w-0">
                      <span className="block font-medium">{v.user.firstName} {v.user.lastName}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        Waiting {waited(v.submittedAt, now)}
                        {v.attempts > 1 ? ` · Attempt ${v.attempts}` : ""}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {recent.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Recent decisions</CardTitle></CardHeader>
          <CardContent className="pb-6">
            <ul className="divide-y divide-border">
              {recent.map((v) => (
                <li key={v.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block">{v.user.firstName} {v.user.lastName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {v.reviewedAt!.toLocaleDateString()}{v.status === "FAILED" && v.notes ? ` · ${v.notes}` : ""}
                    </span>
                  </span>
                  <Badge variant={v.status === "VERIFIED" ? "success" : "destructive"}>
                    {v.status === "VERIFIED" ? "Approved" : "Rejected"}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
