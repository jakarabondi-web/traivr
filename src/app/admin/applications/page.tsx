import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { UserPlus, CheckCircle2 } from "lucide-react";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { can } from "@/lib/permissions/can";
import { getApplicantReadiness, getTrainerStages, type ApplicantReadiness } from "@/server/services/trainer-gate";
import { PageHeader } from "@/components/shared/page-header";
import { KpiCard } from "@/components/shared/kpi-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge-status";
import { Badge } from "@/components/ui/badge";
import { RUBRIC_MAX } from "@/lib/assessments/rubric";
import { ApplicationReviewActions } from "@/components/admin/application-review";
import { RemindTrainers } from "@/components/admin/remind-trainers";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Trainer applications" };

/**
 * What the reviewer sees for the assessment: the score against the
 * assessment's own pass bar, not a restated pass/fail badge. "72%" next to
 * "needs 80%" is a decision a reviewer can make; "Failed" on its own is
 * just decideApplication's answer repeated back to them.
 */
function AssessmentEvidence({ readiness }: { readiness: ApplicantReadiness }) {
  const attempt = readiness.latestAttempt;
  if (!attempt) {
    return <Badge variant="outline">Assessment not started</Badge>;
  }

  const scorePct = attempt.score != null ? Math.round(attempt.score * 100) : null;
  const thresholdPct = Math.round(attempt.passThreshold * 100);
  const passed = attempt.status === "PASSED";

  return (
    <div className="space-y-0.5">
      <Badge variant={passed ? "success" : attempt.status === "FAILED" ? "destructive" : "outline"}>
        {attempt.assessmentDomain}
        {scorePct != null ? ` — ${scorePct}%` : ` — ${attempt.status.replace(/_/g, " ").toLowerCase()}`}
      </Badge>
      {attempt.writtenScore != null ? (
        <p className="text-[11px] text-muted-foreground">Written answers: {Math.round(attempt.writtenScore * RUBRIC_MAX)} of {RUBRIC_MAX}</p>
      ) : null}
      {attempt.status === "UNDER_REVIEW" ? (
        <p className="text-[11px] text-muted-foreground">Written answers need your grading</p>
      ) : scorePct != null && !passed ? (
        <p className="text-[11px] text-muted-foreground">Needs {thresholdPct}% to pass</p>
      ) : null}
    </div>
  );
}

/**
 * What the reviewer sees for identity: the overall status, plus which
 * specific check failed when it isn't a clean VERIFIED — "face match
 * failed" tells a reviewer something "Not verified" does not.
 */
function IdentityEvidence({ readiness }: { readiness: ApplicantReadiness }) {
  const checks = readiness.identityChecks;
  const failed =
    checks &&
    ([
      ["Document", checks.documentAuthentic],
      ["Liveness", checks.livenessPassed],
      ["Face match", checks.faceMatchPassed],
      ["Duplicate check", checks.duplicateCheckPassed],
    ] as const).filter(([, v]) => v === "FAIL");

  return (
    <div className="space-y-0.5">
      <StatusBadge status={readiness.identityStatus} />
      {failed && failed.length > 0 ? (
        <p className="text-[11px] text-destructive">{failed.map(([label]) => label).join(", ")} failed</p>
      ) : null}
    </div>
  );
}

/** Languages, their own link, and how they found us. */
function ApplicantFacts({ user, inviter }: { inviter: { firstName: string; lastName: string } | null; user: { id: string; signupSource: string | null; trainerProfile: { profileUrl: string | null; cvAssetId: string | null; languages: { language: { name: string } }[] } | null } }) {
  const p = user.trainerProfile;
  const from = inviter ? `Invited by ${inviter.firstName} ${inviter.lastName}` : user.signupSource ? `From ${user.signupSource}` : null;
  return (
    <div className="mt-1 max-w-sm space-y-0.5 text-xs text-muted-foreground">
      {p?.languages.length ? <p>{p.languages.map((l) => l.language.name).join(", ")}</p> : null}
      {p?.cvAssetId ? <p><a href={`/api/admin/cv/${user.id}`} download className="text-primary underline">Download CV</a></p> : null}
      {p?.profileUrl ? <p><a href={p.profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline">Their profile</a></p> : null}
      {from ? <p>{from}</p> : null}
    </div>
  );
}

const DAY = 86_400_000;
/** Steps the applicant has to act on, so a reminder makes sense. Matches the reminder emails. */
const REMINDABLE = ["application_not_started", "assessment_required", "readiness_required", "identity_required"];
const isTestAccount = (email: string) => /\.demo$|@example\.(com|org)$/i.test(email);

const VIEWS = [
  { key: "all", label: "All" },
  { key: "ready", label: "Ready to approve" },
  { key: "grade", label: "Needs your grading" },
  { key: "waiting", label: "Waiting on assessment" },
  { key: "info", label: "You asked for more info" },
] as const;
const SORTS = [
  { key: "newest", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
  { key: "name", label: "Name A–Z" },
  { key: "score", label: "Best written answers" },
] as const;

export default async function ApplicationsPage({
  searchParams,
}: { searchParams: Promise<{ q?: string; view?: string; sort?: string; tests?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const canApprove = can(session.user.roles, "trainer.approve");
  const sp = await searchParams;
  const q = sp.q?.trim().toLowerCase() || undefined;
  const view = VIEWS.some((v) => v.key === sp.view) ? sp.view! : "all";
  const sort = SORTS.some((x) => x.key === sp.sort) ? sp.sort! : "newest";
  const showTests = sp.tests === "1";
  const now = new Date().getTime();

  const [pendingApps, decided, counts] = await Promise.all([
    prisma.application.findMany({
      where: { status: { in: ["SUBMITTED", "UNDER_REVIEW", "ADDITIONAL_INFO_REQUIRED"] }, user: { deletedAt: null } },
      include: { user: { include: { trainerProfile: { include: { languages: { include: { language: true } } } } } } },
      orderBy: { submittedAt: "desc" },
    }),
    prisma.application.findMany({
      where: { status: { in: ["APPROVED", "REJECTED", "WAITLISTED"] } },
      include: { user: true },
      orderBy: { decidedAt: "desc" },
      take: 15,
    }),
    prisma.application.groupBy({ by: ["status"], _count: true }),
  ]);

  const testCount = pendingApps.filter((a) => isTestAccount(a.user.email)).length;
  const real = showTests ? pendingApps : pendingApps.filter((a) => !isTestAccount(a.user.email));
  const ids = real.map((a) => a.userId);

  // One readiness lookup per applicant — this is the same evidence
  // decideApplication checks server-side, fetched here purely to show the
  // reviewer why Approve is or isn't available, not to re-derive the rule.
  const [readinessEntries, stages, reminders, inviters] = await Promise.all([
    Promise.all(real.map(async (a) => [a.userId, await getApplicantReadiness(a.userId, a.domain)] as const)),
    getTrainerStages(ids),
    prisma.onboardingReminder.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _count: { _all: true }, _max: { sentAt: true } }),
    prisma.user.findMany({
      where: { id: { in: real.map((a) => a.user.referredById).filter((id): id is string => id !== null) } },
      select: { id: true, firstName: true, lastName: true },
    }),
  ]);
  const readinessByUserId = new Map(readinessEntries);
  const reminded = new Map(reminders.map((r) => [r.userId, { count: r._count._all, last: r._max.sentAt }]));

  const all = real.map((a) => {
    const readiness = readinessByUserId.get(a.userId)!;
    const stage = stages.get(a.userId) ?? "under_review";
    const rem = reminded.get(a.userId);
    return {
      ...a, readiness, rem,
      inviter: inviters.find((i) => i.id === a.user.referredById) ?? null,
      // Exam handed in but its written answers aren't graded yet: waiting on us, not on them.
      bucket: readiness.readyForApproval ? "ready" : a.status === "ADDITIONAL_INFO_REQUIRED" ? "info" : stage === "under_review" ? "grade" : "waiting",
      canRemind: REMINDABLE.includes(stage),
      cooling: Boolean(rem?.last && now - rem.last.getTime() < DAY),
    };
  });

  const viewCount = (k: string) => (k === "all" ? all.length : all.filter((a) => a.bucket === k).length);
  const pending = all
    .filter((a) => view === "all" || a.bucket === view)
    .filter((a) => !q || `${a.user.firstName} ${a.user.lastName} ${a.user.email} ${a.domain ?? ""}`.toLowerCase().includes(q));
  pending.sort((a, b) => {
    switch (sort) {
      case "oldest": return (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0);
      case "name": return `${a.user.firstName} ${a.user.lastName}`.localeCompare(`${b.user.firstName} ${b.user.lastName}`);
      case "score": {
        const of = (x: typeof a) => (x.readiness.latestAttempt?.writtenScore ?? -1) * 10 + (x.readiness.latestAttempt?.score ?? -1);
        return of(b) - of(a);
      }
      default: return (b.submittedAt?.getTime() ?? 0) - (a.submittedAt?.getTime() ?? 0);
    }
  });
  const remindable = pending.filter((a) => a.canRemind && !a.cooling);

  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { q: sp.q?.trim() || undefined, view, sort, tests: showTests ? "1" : undefined, ...over };
    for (const [k, v] of Object.entries(next)) if (v && !(k === "view" && v === "all") && !(k === "sort" && v === "newest")) p.set(k, v);
    const str = p.toString();
    return `/admin/applications${str ? `?${str}` : ""}`;
  };
  const countFor = (st: string) => counts.find((c) => c.status === st)?._count ?? 0;
  const ago = (d: Date) => { const n = Math.floor((now - d.getTime()) / DAY); return n < 1 ? "today" : n === 1 ? "1 day ago" : `${n} days ago`; };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trainer applications"
        description="Review applicants and decide who joins the network. Every decision emails the applicant."
        actions={canApprove && remindable.length > 0 ? (
          <RemindTrainers userIds={remindable.slice(0, 100).map((a) => a.userId)} label={`Remind ${Math.min(remindable.length, 100)} in this view`} variant="violet" />
        ) : null}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Awaiting review" value={String(all.length)} icon={UserPlus} />
        <KpiCard label="Ready to approve" value={String(viewCount("ready"))} icon={CheckCircle2} />
        <KpiCard label="Needs your grading" value={String(viewCount("grade"))} />
        <KpiCard label="Approved" value={String(countFor("APPROVED"))} />
      </div>

      <nav aria-label="Filter applications" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link key={v.key} href={href({ view: v.key })} aria-current={view === v.key ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm transition-colors", view === v.key ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>
            {v.label} <span className="tabular-nums opacity-70">{viewCount(v.key)}</span>
          </Link>
        ))}
      </nav>

      <form className="flex flex-wrap items-center gap-2">
        {view !== "all" ? <input type="hidden" name="view" value={view} /> : null}
        {showTests ? <input type="hidden" name="tests" value="1" /> : null}
        <input name="q" defaultValue={sp.q} placeholder="Search by name, email or field…" aria-label="Search applications"
          className="h-9 min-w-48 max-w-sm flex-1 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" />
        <select name="sort" defaultValue={sort} aria-label="Sort applications"
          className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30">
          {SORTS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
        <Button type="submit" variant="outline" size="sm">Apply</Button>
        {sp.q || view !== "all" || sp.sort ? <Button variant="ghost" size="sm" asChild><Link href={href({ q: undefined, view: "all", sort: "newest" })}>Clear</Link></Button> : null}
        {testCount > 0 ? (
          <Link href={href({ tests: showTests ? undefined : "1" })} className="ml-auto text-xs text-muted-foreground underline">
            {showTests ? "Hide" : "Show"} {testCount} test account{testCount === 1 ? "" : "s"}
          </Link>
        ) : null}
      </form>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Awaiting review</CardTitle>
        </CardHeader>
        <CardContent className="pb-6">
          {pending.length === 0 ? (
            <EmptyState icon={CheckCircle2} title={all.length === 0 ? "Nothing waiting" : "No applications match"} description={all.length === 0 ? "New applications appear here." : undefined} />
          ) : (
            /* One stacked layout at every width. The old desktop table pushed
               Waitlist and Decline off the right edge with no sign they
               existed; here the decision buttons wrap under the evidence. */
            <ul className="space-y-3">
              {pending.map((a) => (
                <li key={a.id} className="rounded-lg border border-border p-4 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-6">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/trainers/${a.userId}`} className="font-medium hover:underline">{a.user.firstName} {a.user.lastName}</Link>
                      <StatusBadge status={a.status} />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{a.user.email}</p>
                    {a.user.trainerProfile?.headline ? (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{a.user.trainerProfile.headline}</p>
                    ) : null}
                    <ApplicantFacts user={a.user} inviter={a.inviter} />
                    <dl className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <div className="flex gap-1"><dt className="text-muted-foreground">Field</dt><dd>{a.domain ?? "—"}</dd></div>
                      <div className="flex gap-1"><dt className="text-muted-foreground">Submitted</dt><dd>{a.submittedAt ? `${a.submittedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} (${ago(a.submittedAt)})` : "—"}</dd></div>
                      <div className="flex gap-1"><dt className="text-muted-foreground">Reminders</dt><dd>{a.rem ? `${a.rem.count} sent${a.rem.last ? `, last ${ago(a.rem.last)}` : ""}` : "none"}</dd></div>
                    </dl>
                  </div>

                  <div className="mt-3 flex flex-col gap-3 lg:mt-0 lg:items-end">
                    <div className="flex flex-wrap gap-3 lg:justify-end">
                      <AssessmentEvidence readiness={a.readiness} />
                      <IdentityEvidence readiness={a.readiness} />
                    </div>
                    {canApprove ? (
                      <div className="flex flex-wrap items-start gap-2 lg:justify-end">
                        <ApplicationReviewActions
                          applicationId={a.id}
                          applicantName={`${a.user.firstName} ${a.user.lastName}`}
                          readyForApproval={a.readiness.readyForApproval}
                        />
                        {a.bucket === "grade" ? (
                          <Button size="sm" variant="violet" asChild><Link href="/admin/assessments">Grade exam</Link></Button>
                        ) : null}
                        {a.canRemind ? (
                          <RemindTrainers userIds={[a.userId]} label="Remind" variant="ghost" disabledReason={a.cooling ? "Reminded in the last 24 hours" : undefined} />
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">View only</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Recently decided</CardTitle></CardHeader>
        <CardContent className="pb-6">
          {decided.length === 0 ? (
            <EmptyState title="No decisions yet" />
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Applicant</TableHead><TableHead>Decided</TableHead><TableHead>Outcome</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {decided.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell><Link href={`/admin/trainers/${a.userId}`} className="hover:underline">{a.user.firstName} {a.user.lastName}</Link></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{a.decidedAt?.toLocaleDateString() ?? "—"}</TableCell>
                    <TableCell><StatusBadge status={a.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
