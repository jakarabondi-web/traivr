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

  return (
    <div className="space-y-6">
      <PageHeader title="Assessments" description="Qualification tests and attempts needing human grading." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Awaiting grading" value={String(needsReview.length)} icon={GraduationCap} />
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
            <Table>
              <TableHeader><TableRow>
                <TableHead>Candidate</TableHead><TableHead>Assessment</TableHead>
                <TableHead>Auto score</TableHead><TableHead>Check first</TableHead><TableHead>Submitted</TableHead>
                <TableHead className="text-right">Grade</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {queue.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell><Link href={`/admin/trainers/${a.userId}`} className="hover:underline">{a.user.firstName} {a.user.lastName}</Link></TableCell>
                    <TableCell>{a.assessment.title}</TableCell>
                    <TableCell className="tabular-nums">{a.score != null ? `${Math.round(a.score * 100)}%` : "—"}</TableCell>
                    <TableCell>
                      {a.flagLabels.length === 0 ? <span className="text-xs text-muted-foreground">None</span> : (
                        <div className="flex flex-wrap gap-1">{a.flagLabels.map((f) => <Badge key={f} variant="warning">{f}</Badge>)}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{a.submittedAt?.toLocaleDateString() ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <GradeAttemptActions attemptId={a.id} candidateName={`${a.user.firstName} ${a.user.lastName}`} answers={a.answers} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
