"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { assertCan } from "@/lib/permissions/can";
import { sendEmail } from "@/lib/email/client";
import { assessmentGradedEmail } from "@/emails/trainer";
import { recordApplicationDecision } from "@/server/services/application-decisions";
import { assertReadyForApplicationApproval, GateError } from "@/server/services/trainer-gate";
import { RUBRIC, RUBRIC_MAX, isRubricRatings, rubricTotal, type RubricRatings } from "@/lib/assessments/rubric";

export type ActionState = { status: "idle" | "success" | "error"; message?: string };

const schema = z.object({
  attemptId: z.string().uuid(),
  /** "approve" = pass the exam and approve the application in one step. */
  pass: z.enum(["true", "false", "approve"]),
  note: z.string().default(""),
});

/**
 * Human grading for attempts whose written answers can't be auto-scored.
 * Only reachable once the auto-graded portion has already passed.
 */
export async function gradeAttempt(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  assertCan(session.user.roles, "trainer.approve");

  const parsed = schema.safeParse({
    attemptId: formData.get("attemptId"),
    pass: formData.get("pass"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) return { status: "error", message: "Invalid grading input." };

  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: parsed.data.attemptId },
    include: { user: true, assessment: true, responses: { include: { question: { select: { type: true } } } } },
  });
  if (!attempt) return { status: "error", message: "Attempt not found." };
  if (attempt.status !== "UNDER_REVIEW") {
    return { status: "error", message: "This attempt isn't awaiting grading." };
  }

  const passed = parsed.data.pass !== "false";
  const alsoApprove = parsed.data.pass === "approve";

  // The reviewer's ratings, one set per written answer. Required for all of
  // them: a result with half a rubric can't be compared with anyone else's.
  const written = attempt.responses.filter((r) => r.question.type === "WRITTEN_RESPONSE");
  const rated: { id: string; rubric: RubricRatings }[] = [];
  for (const r of written) {
    const rubric = Object.fromEntries(RUBRIC.map((c) => [c.key, Number(formData.get(`r_${r.id}_${c.key}`) ?? NaN)]));
    if (!isRubricRatings(rubric)) return { status: "error", message: "Rate every point on every answer before you pass or fail it." };
    rated.push({ id: r.id, rubric });
  }
  const writtenScore = rated.length > 0 ? rated.reduce((sum, r) => sum + rubricTotal(r.rubric), 0) / (rated.length * RUBRIC_MAX) : null;

  await prisma.$transaction([
    prisma.assessmentAttempt.update({
      where: { id: attempt.id },
      data: { status: passed ? "PASSED" : "FAILED", writtenScore, gradedAt: new Date() },
    }),
    ...rated.map((r) => prisma.assessmentResponse.update({ where: { id: r.id }, data: { rubric: r.rubric } })),
    prisma.notification.create({
      data: {
        userId: attempt.userId,
        type: "assessment_graded",
        title: passed ? "Assessment passed" : "Assessment not passed",
        body: parsed.data.note || (passed
          ? "Your written answers were reviewed and accepted."
          : "Your written answers didn't meet the bar this time."),
        link: "/trainer/assessments",
      },
    }),
    prisma.auditLog.create({
      data: {
        actorId: session.user.id,
        action: passed ? "assessment.graded_pass" : "assessment.graded_fail",
        entityType: "AssessmentAttempt",
        entityId: attempt.id,
        metadata: { assessment: attempt.assessment.title, writtenScore },
      },
    }),
  ]);

  revalidatePath("/admin/assessments");
  revalidatePath("/admin/applications");
  revalidatePath("/admin/trainers");

  // "Pass and approve": the same checks and the same email as approving from
  // the Applications page. The exam result stands even if approval can't.
  if (alsoApprove) {
    const application = await prisma.application.findUnique({ where: { userId: attempt.userId }, include: { user: true } });
    if (!application || !["SUBMITTED", "UNDER_REVIEW", "ADDITIONAL_INFO_REQUIRED"].includes(application.status)) {
      await mailResult();
      return { status: "success", message: "Marked as passed. There was no open application to approve." };
    }
    try {
      await assertReadyForApplicationApproval(attempt.userId);
    } catch (err) {
      if (!(err instanceof GateError)) throw err;
      await mailResult();
      return { status: "success", message: "Marked as passed, but not approved: only the exam for their field counts toward approval." };
    }
    await recordApplicationDecision({ application, decision: "APPROVED", message: "", actorId: session.user.id });
    return { status: "success", message: "Passed and approved. They've been emailed." };
  }

  await mailResult();
  return { status: "success", message: passed ? "Marked as passed. They've been emailed." : "Marked as failed. They've been emailed." };

  // A lost email mustn't undo a grade that is already saved.
  async function mailResult() {
    try {
      await sendEmail({ to: attempt!.user.email, ...assessmentGradedEmail(attempt!.user.firstName, attempt!.assessment.title, passed, parsed.data!.note) });
    } catch (err) {
      console.error("[grade] result email", err instanceof Error ? err.message : err);
    }
  }
}
