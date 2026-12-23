import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Users } from "lucide-react";
import type { Prisma } from "@prisma/client";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { can } from "@/lib/permissions/can";
import { getTrainerStages } from "@/server/services/trainer-gate";
import type { TrainerGateState } from "@/lib/permissions/gating";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { RemindTrainers } from "@/components/admin/remind-trainers";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Trainers" };

type Stage = TrainerGateState["stage"];
const DAY = 86_400_000;
const PAGE_SIZE = 50;
/** Steps the trainer has to act on, so a reminder makes sense. Matches the reminder emails. */
const REMINDABLE: Stage[] = ["application_not_started", "assessment_required", "readiness_required", "identity_required"];
const STUCK_AFTER_DAYS = 2;

const STAGE: Record<Stage, { label: string; variant: "outline" | "warning" | "info" | "success" | "destructive" | "secondary" }> = {
  application_not_started: { label: "Application not finished", variant: "warning" },
  assessment_required: { label: "Needs assessment", variant: "warning" },
  under_review: { label: "Waiting for your review", variant: "info" },
  more_info_required: { label: "You asked for more info", variant: "info" },
  readiness_required: { label: "Readiness questions", variant: "warning" },
  identity_required: { label: "ID check needed", variant: "warning" },
  identity_processing: { label: "ID being checked", variant: "info" },
  approved: { label: "Ready for work", variant: "success" },
  rejected: { label: "Rejected", variant: "destructive" },
  waitlisted: { label: "Waitlisted", variant: "secondary" },
  suspended: { label: "Suspended", variant: "destructive" },
};

const VIEWS = [
  { key: "all", label: "All" },
  { key: "stuck", label: "Stuck" },
  { key: "application_not_started", label: "Application not finished" },
  { key: "assessment_required", label: "Needs assessment" },
  { key: "review", label: "Waiting for review" },
  { key: "readiness_required", label: "Readiness" },
  { key: "identity", label: "ID check" },
  { key: "approved", label: "Ready for work" },
  { key: "closed", label: "Rejected / waitlisted" },
] as const;

const SORTS = [
  { key: "newest", label: "Newest applicants" },
  { key: "oldest", label: "Oldest applicants" },
  { key: "active", label: "Recently active" },
  { key: "stuck", label: "Stuck longest" },
  { key: "name", label: "Name A–Z" },
  { key: "quality", label: "Highest quality" },
] as const;

function inView(view: string, stage: Stage, quietDays: number) {
  switch (view) {
    case "stuck": return REMINDABLE.includes(stage) && quietDays >= STUCK_AFTER_DAYS;
    case "review": return stage === "under_review" || stage === "more_info_required";
    case "identity": return stage === "identity_required" || stage === "identity_processing";
    case "closed": return stage === "rejected" || stage === "waitlisted" || stage === "suspended";
    case "all": return true;
    default: return stage === view;
  }
}

const ago = (days: number) => (days < 1 ? "today" : days < 2 ? "1 day ago" : `${Math.floor(days)} days ago`);

export default async function AdminTrainersPage({
  searchParams,
}: { searchParams: Promise<{ q?: string; view?: string; sort?: string; page?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const sp = await searchParams;
  const q = sp.q?.trim() || undefined;
  const view = VIEWS.some((v) => v.key === sp.view) ? sp.view! : "all";
  const sort = SORTS.some((s) => s.key === sp.sort) ? sp.sort! : view === "stuck" ? "stuck" : "newest";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const canRemind = can(session.user.roles, "trainer.approve");
  const now = new Date().getTime();

  const where: Prisma.TrainerProfileWhereInput = {
    user: {
      deletedAt: null,
      ...(q ? { OR: [
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ] } : {}),
    },
  };
  const trainers = await prisma.trainerProfile.findMany({
    where,
    include: {
      user: {
        select: {
          id: true, firstName: true, lastName: true, email: true, createdAt: true, lastLoginAt: true,
          application: { select: { domain: true, submittedAt: true, decidedAt: true } },
          riskFlags: { where: { status: "OPEN" }, select: { id: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });

  const ids = trainers.map((t) => t.user.id);
  const [stages, reminders] = await Promise.all([
    getTrainerStages(ids),
    prisma.onboardingReminder.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _count: { _all: true }, _max: { sentAt: true } }),
  ]);
  const reminded = new Map(reminders.map((r) => [r.userId, { count: r._count._all, last: r._max.sentAt }]));

  const rows = trainers.map((t) => {
    const u = t.user;
    const lastMove = Math.max(...[u.createdAt, u.lastLoginAt, u.application?.submittedAt, u.application?.decidedAt].map((d) => d?.getTime() ?? 0));
    const stage = stages.get(u.id) ?? "application_not_started";
    return { t, u, stage, quietDays: (now - lastMove) / DAY, lastMove, rem: reminded.get(u.id) };
  });

  const counts = Object.fromEntries(VIEWS.map((v) => [v.key, rows.filter((r) => inView(v.key, r.stage, r.quietDays)).length]));
  const filtered = rows.filter((r) => inView(view, r.stage, r.quietDays));
  filtered.sort((a, b) => {
    switch (sort) {
      case "oldest": return a.u.createdAt.getTime() - b.u.createdAt.getTime();
      case "active": return b.lastMove - a.lastMove;
      case "stuck": return b.quietDays - a.quietDays;
      case "name": return `${a.u.firstName} ${a.u.lastName}`.localeCompare(`${b.u.firstName} ${b.u.lastName}`);
      case "quality": return (b.t.qualityScore ?? -1) - (a.t.qualityScore ?? -1);
      default: return b.u.createdAt.getTime() - a.u.createdAt.getTime();
    }
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice((Math.min(page, pages) - 1) * PAGE_SIZE, Math.min(page, pages) * PAGE_SIZE);
  const remindable = filtered.filter((r) => REMINDABLE.includes(r.stage) && !(r.rem?.last && now - r.rem.last.getTime() < DAY));

  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { q, view, sort, page: undefined as string | undefined, ...over };
    for (const [k, v] of Object.entries(next)) if (v && !(k === "view" && v === "all") && !(k === "page" && v === "1")) p.set(k, v);
    const s = p.toString();
    return `/admin/trainers${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trainers"
        description={`${rows.length} trainer${rows.length === 1 ? "" : "s"}. ${counts.stuck} stuck for ${STUCK_AFTER_DAYS}+ days. Reminders also go out by themselves after 2 and 7 quiet days.`}
        actions={canRemind && remindable.length > 0 ? (
          <RemindTrainers userIds={remindable.slice(0, 100).map((r) => r.u.id)} label={`Remind ${Math.min(remindable.length, 100)} in this view`} variant="violet" />
        ) : null}
      />

      <nav aria-label="Filter trainers" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link key={v.key} href={href({ view: v.key })} aria-current={view === v.key ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm transition-colors", view === v.key ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>
            {v.label} <span className="tabular-nums opacity-70">{counts[v.key]}</span>
          </Link>
        ))}
      </nav>

      <form className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="view" value={view === "all" ? "" : view} />
        <input name="q" defaultValue={q} placeholder="Search by name or email…" aria-label="Search trainers"
          className="h-9 min-w-48 max-w-sm flex-1 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" />
        <select name="sort" defaultValue={sort} aria-label="Sort trainers"
          className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30">
          {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <Button type="submit" variant="outline" size="sm">Apply</Button>
        {q || view !== "all" || sp.sort ? <Button variant="ghost" size="sm" asChild><Link href="/admin/trainers">Clear</Link></Button> : null}
      </form>

      <Card>
        <CardContent className="pt-6 pb-6">
          {shown.length === 0 ? (
            <EmptyState icon={Users} title={view === "stuck" ? "No one is stuck right now" : "No trainers found"} />
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Name</TableHead><TableHead>Applied</TableHead><TableHead>Where they are</TableHead>
                <TableHead>Last activity</TableHead><TableHead>Quality</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {shown.map(({ t, u, stage, quietDays, rem }) => {
                  const st = STAGE[stage];
                  const stuck = REMINDABLE.includes(stage) && quietDays >= STUCK_AFTER_DAYS;
                  const cooling = rem?.last && now - rem.last.getTime() < DAY;
                  return (
                    <TableRow key={t.id} className="relative cursor-pointer hover:bg-accent/50">
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Link href={`/admin/trainers/${u.id}`} className="font-medium after:absolute after:inset-0 hover:underline">{u.firstName} {u.lastName}</Link>
                          {u.riskFlags.length ? <Badge variant="destructive">{u.riskFlags.length} flag{u.riskFlags.length === 1 ? "" : "s"}</Badge> : null}
                        </div>
                        <p className="max-w-52 truncate text-xs text-muted-foreground">{u.email}{u.application?.domain ? ` · ${u.application.domain}` : ""}</p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{u.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</TableCell>
                      <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        <p className={stuck ? "font-medium text-warning-foreground" : "text-muted-foreground"}>{ago(quietDays)}{stuck ? " · stuck" : ""}</p>
                        <p className="text-muted-foreground">{rem ? `${rem.count} sent, last ${rem.last ? ago((now - rem.last.getTime()) / DAY) : ""}` : "Not reminded"}</p>
                      </TableCell>
                      <TableCell className="tabular-nums">{t.qualityScore ? `${Math.round(t.qualityScore * 100)}%` : "—"}</TableCell>
                      <TableCell className="text-right">
                        {canRemind && REMINDABLE.includes(stage) ? (
                          <RemindTrainers userIds={[u.id]} label="Remind" variant="ghost" disabledReason={cooling ? "Reminded in the last 24 hours" : undefined} />
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {pages > 1 ? (
            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Page {Math.min(page, pages)} of {pages} · {filtered.length} trainers</span>
              <div className="flex gap-2">
                {page > 1 ? <Button variant="outline" size="sm" asChild><Link href={href({ page: String(page - 1) })}>Previous</Link></Button> : null}
                {page < pages ? <Button variant="outline" size="sm" asChild><Link href={href({ page: String(page + 1) })}>Next</Link></Button> : null}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
