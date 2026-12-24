import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GraduationCap } from "lucide-react";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { KpiCard } from "@/components/shared/kpi-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { RUBRIC, RUBRIC_MAX, RUBRIC_PASS_TOTAL, answerFlags } from "@/lib/assessments/rubric";
import { can } from "@/lib/permissions/can";
import { isTestAccount } from "@/lib/utils/test-account";
import { GradeAttemptActions } from "@/components/admin/grade-attempt";

export const metadata: Metadata = { title: "Assessments" };

export default async function AdminAssessmentsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const [assessments, needsReview, counts] = await Promise.all([
    prisma.assessment.findMany({
      include: { _count: { select: { questions: true, attempts: true } } },
      orderBy: { title: "asc" },
    }),
    prisma.assessmentAttempt.findMany({
      where: { status: "UNDER_REVIEW" },
      include: {
        user: true,
        assessment: true,
        responses: { include: { question: true } },
      },
      orderBy: { submittedAt: "asc" },
    }),
    prisma.assessmentAttempt.groupBy({ by: ["status"], _count: true }),
  ]);
  const countFor = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;

  // Other applicants' answers to the same written questions, to spot copies.
  const writtenIds = [...new Set(needsReview.flatMap((a) => a.responses.filter((r) => r.question.type === "WRITTEN_RESPONSE").map((r) => r.questionId)))];
  const allAnswers = writtenIds.length === 0 ? [] : await prisma.assessmentResponse.findMany({
    where: { questionId: { in: writtenIds } },
    select: { questionId: true, answer: true, attempt: { select: { userId: true } } },
    take: 3000,
  });
  const queue = needsReview.map((a) => {
    const secondsTaken = a.startedAt && a.submittedAt ? (a.submittedAt.getTime() - a.startedAt.getTime()) / 1000 : null;
    const answers = a.responses.filter((r) => r.question.type === "WRITTEN_RESPONSE").map((r) => ({
      responseId: r.id,
      prompt: r.question.prompt,
      answer: String(r.answer ?? ""),
      flags: answerFlags({
        answer: String(r.answer ?? ""),
        others: allAnswers.filter((o) => o.questionId === r.questionId && o.attempt.userId !== a.userId).map((o) => String(o.answer ?? "")),
        secondsTaken,
        timeLimitMins: a.assessment.timeLimitMins,
      }),
    }));
    return { ...a, answers, flagLabels: [...new Set(answers.flatMap((x) => x.flags.map((f) => f.label)))] };
  });

  // One row per person. Someone can hand in two exams, and only one pass is
  // needed to move them on, so the list is people waiting, not exams waiting.
  const userIds = [...new Set(queue.map((a) => a.userId))];
  const [qualified, openApplications] = await Promise.all([
    prisma.assessmentAttempt.findMany({
      where: { userId: { in: userIds }, status: "PASSED", assessment: { stage: "QUALIFICATION" } },
      select: { userId: true }, distinct: ["userId"],
    }),
    prisma.application.findMany({
      where: { userId: { in: userIds }, status: { in: ["SUBMITTED", "UNDER_REVIEW", "ADDITIONAL_INFO_REQUIRED"] } },
      select: { userId: true },
    }),
  ]);
  const qualifiedSet = new Set(qualified.map((q) => q.userId));
  const openSet = new Set(openApplications.map((o) => o.userId));
  const canApprove = can(session.user.roles, "trainer.approve");
  const people = userIds
    .map((id) => {
      const exams = queue.filter((a) => a.userId === id);
      return { id, user: exams[0]!.user, exams, alreadyQualified: qualifiedSet.has(id), isTest: isTestAccount(exams[0]!.user.email), oldest: Math.min(...exams.map((e) => e.submittedAt?.getTime() ?? 0)) };
    })
    // People still blocked first, longest wait first; then those already qualified; test accounts last.
    .sort((a, b) => Number(a.isTest) - Number(b.isTest) || Number(a.alreadyQualified) - Number(b.alreadyQualified) || a.oldest - b.oldest);

  return (
    <div className="space-y-6">
      <PageHeader title="Assessments" description="Qualification tests and attempts needing human grading." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="People awaiting grading" value={String(people.filter((p) => !p.isTest).length)} icon={GraduationCap} />
        <KpiCard label="Passed" value={String(countFor("PASSED"))} />
        <KpiCard label="Failed" value={String(countFor("FAILED"))} />
        <KpiCard label="In progress" value={String(countFor("IN_PROGRESS"))} />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Awaiting human grading</CardTitle></CardHeader>
        <CardContent className="pb-6">
          {needsReview.length === 0 ? (
            <EmptyState icon={GraduationCap} title="Nothing to grade"
              description="Attempts with written answers appear here after the auto-graded portion passes." />
          ) : (
            <ul className="space-y-3">
              {people.map((p) => (
                <li key={p.id} className="rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/trainers/${p.id}`} className="font-medium hover:underline">{p.user.firstName} {p.user.lastName}</Link>
                    <span className="text-xs text-muted-foreground">{p.user.email}</span>
                    {p.isTest ? <Badge variant="outline">Test account</Badge> : null}
                    {p.alreadyQualified ? <Badge variant="success">Already qualified</Badge> : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {p.alreadyQualified
                      ? "They've already passed an exam, so nothing here is holding them up. Grade these when you have time."
                      : p.exams.length > 1
                        ? `${p.exams.length} exams handed in. Passing one is enough to move them forward.`
                        : "Waiting on this exam to move forward."}
                  </p>
                  <ul className="mt-3 divide-y divide-border border-t border-border">
                    {p.exams.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="text-sm">{a.assessment.title}</p>
                          <p className="text-xs text-muted-foreground">
                            Auto score {a.score != null ? `${Math.round(a.score * 100)}%` : "—"} · handed in {a.submittedAt?.toLocaleDateString("en-US", { month: "short", day: "numeric" }) ?? "—"}
                          </p>
                          {a.flagLabels.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">{a.flagLabels.map((f) => <Badge key={f} variant="warning">{f}</Badge>)}</div>
                          ) : null}
                        </div>
                        <GradeAttemptActions
                          attemptId={a.id}
                          candidateName={`${p.user.firstName} ${p.user.lastName}`}
                          answers={a.answers}
                          canApprove={canApprove && openSet.has(p.id) && a.assessment.stage === "QUALIFICATION"}
                        />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Grading guide</CardTitle></CardHeader>
        <CardContent className="space-y-4 pb-6 text-sm">
          <p className="text-muted-foreground">
            Every written answer is rated on the same four points, 0 to 2 each, for {RUBRIC_MAX} in total. The Grade box
            suggests Pass when every answer scores {RUBRIC_PASS_TOTAL} or more and nothing is rated 0 for answering the
            question, reasoning or English. The suggestion is a guide: the decision is yours.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {RUBRIC.map((c) => (
              <div key={c.key} className="rounded-lg border border-border p-3">
                <p className="font-medium">{c.label}</p>
                <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">
                  {c.levels.map((d, i) => <li key={i}><span className="font-semibold text-foreground">{i}</span> · {d}</li>)}
                </ul>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            A strong answer names a specific case, says which response is worse and why, and says what a better response
            would do. Length and polish don&apos;t earn marks. Warnings under &quot;Check first&quot; (very short, not in English,
            matches another applicant, exam finished very fast) are reasons to look closely, not reasons to fail.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Assessment bank</CardTitle></CardHeader>
        <CardContent className="pb-6">
          {assessments.length === 0 ? <EmptyState title="No assessments configured" /> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Title</TableHead><TableHead>Domain</TableHead><TableHead>Questions</TableHead>
                <TableHead>Attempts</TableHead><TableHead>Pass mark</TableHead><TableHead>Active</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {assessments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.title}</TableCell>
                    <TableCell className="text-sm">{a.domain}</TableCell>
                    <TableCell className="tabular-nums">{a._count.questions}</TableCell>
                    <TableCell className="tabular-nums">{a._count.attempts}</TableCell>
                    <TableCell className="tabular-nums">{Math.round(a.passThreshold * 100)}%</TableCell>
                    <TableCell>{a.isActive ? <Badge variant="success">Active</Badge> : <Badge variant="outline">Inactive</Badge>}</TableCell>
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
