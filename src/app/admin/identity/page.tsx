import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronRight, ScanFace, XCircle, Zap } from "lucide-react";

import { WaitingChecks } from "@/components/admin/identity/waiting-checks";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { concerns, type Precheck } from "@/lib/identity/review/triage";
import { can } from "@/lib/permissions/can";
import { activeClaim, idReuse, pendingManualReviews } from "@/server/services/manual-identity-review";

export const metadata: Metadata = { title: "ID checks" };

function waited(since: Date | null, now: Date): string {
  if (!since) return "—";
  const hours = Math.floor((now.getTime() - since.getTime()) / 3_600_000);
  if (hours < 1) return "under an hour";
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return `${Math.floor(hours / 24)} days`;
}

type Row = Awaited<ReturnType<typeof pendingManualReviews>>[number] & { why: string[] };

function QueueGroup({ title, icon, note, items, now, me }: { title: string; icon: React.ReactNode; note: string; items: Row[]; now: Date; me: string }) {
  if (items.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">{icon} {title} ({items.length})</CardTitle>
        <p className="text-sm text-muted-foreground">{note}</p>
      </CardHeader>
      <CardContent className="pb-6">
        <ul className="divide-y divide-border">
          {items.map((v) => {
            const holder = activeClaim(v);
            return (
              <li key={v.id}>
                <Link href={`/admin/identity/${v.userId}`} prefetch={false} className="flex min-h-14 items-center justify-between gap-3 py-3 hover:bg-muted/40">
                  <span className="min-w-0 space-y-0.5">
                    <span className="block font-medium">{v.user.firstName} {v.user.lastName}</span>
                    <span className="block text-sm">{v.why.join(" · ")}</span>
                    <span className="block text-xs text-muted-foreground">
                      Waiting {waited(v.submittedAt, now)}
                      {v.attempts > 1 ? ` · Attempt ${v.attempts}` : ""}
                      {holder && holder !== me ? " · Being reviewed now" : ""}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

// Unfinished photo checks are completed from this page.
export const maxDuration = 60;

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

  // Looked up now, not when sorted: the other account may be newer.
  const reuse = await idReuse(queue);

  const checking = queue.filter((v) => !v.precheckedAt);
  const groups = { ready: [] as Row[], look: [] as Row[], problem: [] as Row[] };
  for (const v of queue) {
    if (!v.precheckedAt) continue;
    const precheck = v.precheck as unknown as Precheck | null;
    const shared = reuse.get(v.userId);
    if (shared === "VERIFIED") {
      groups.problem.push({ ...v, why: ["ID already used on another account"] });
    } else if (shared) {
      const also = precheck ? concerns(precheck) : [];
      groups.look.push({
        ...v,
        why: [shared === "PENDING" ? "Same ID as someone else waiting" : "ID was rejected on another account", ...also],
      });
    } else if (v.triage === "READY") {
      groups.ready.push({ ...v, why: [] });
    } else {
      const why = precheck ? concerns(precheck) : ["Automatic checks didn't finish"];
      groups.look.push({ ...v, why: why.length > 0 ? why : ["Set aside for a closer look"] });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="ID checks" description={`${queue.length} waiting. The site checks each one first, then you decide.`} />

      {queue.length === 0 ? (
        <Card>
          <CardContent className="py-6">
            <EmptyState icon={ScanFace} title="No ID checks waiting" description="New photo submissions appear here." />
          </CardContent>
        </Card>
      ) : null}

      {checking.length > 0 ? <WaitingChecks count={checking.length} /> : null}

      {groups.ready.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="size-4 text-success" /> Looks good ({groups.ready.length})
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Face, name, ID number and photos all passed the automatic checks. Confirm each one by eye.
            </p>
          </CardHeader>
          <CardContent className="pb-6">
            <Button asChild variant="violet" className="w-full sm:w-auto">
              <Link href="/admin/identity/quick" prefetch={false}><Zap className="size-4" /> Start quick review</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <QueueGroup title="Problem" icon={<XCircle className="size-4 text-destructive" />} note="Most likely to be rejected." items={groups.problem} now={now} me={session.user.id} />
      <QueueGroup title="Look closer" icon={<AlertTriangle className="size-4 text-warning-foreground" />} note="Something needs your eye. Open each one." items={groups.look} now={now} me={session.user.id} />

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
