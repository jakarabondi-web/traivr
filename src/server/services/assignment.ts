import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { later } from "@/lib/later";
import { settleTask, taskDue } from "@/server/services/task-state";
import { notifyMatched } from "@/server/services/trainer-mail";
import { assertCanAccessAssignments } from "@/server/services/trainer-gate";
import { checkProjectEligibility } from "@/server/services/work-location";

export class AssignmentError extends Error {}
/** The client has to add money before more work is handed out. */
export class BudgetSpentError extends AssignmentError {}

/**
 * Approves a trainer's application into a real, task-bearing assignment.
 *
 * Reactivates a previously REMOVED assignment rather than erroring on the
 * unique constraint — a trainer who left a project and later reapplies
 * shouldn't be blocked by their own history.
 */
export async function matchApplication(params: { applicationId: string; /** Null when the platform matched them by itself. */ decidedBy: string | null }) {
  const application = await prisma.projectApplication.findUnique({ where: { id: params.applicationId } });
  if (!application) throw new AssignmentError("That application no longer exists.");
  if (application.status !== "APPLIED") {
    throw new AssignmentError("That application has already been decided.");
  }

  const matched = await prisma.$transaction(async (tx) => {
    const updated = await tx.projectApplication.update({
      where: { id: params.applicationId },
      data: { status: "MATCHED", decidedAt: new Date() },
    });

    await tx.projectAssignment.upsert({
      where: { projectId_userId: { projectId: application.projectId, userId: application.userId } },
      create: { projectId: application.projectId, userId: application.userId, status: "ACTIVE" },
      update: { status: "ACTIVE", removedAt: null },
    });

    await tx.auditLog.create({
      data: {
        actorId: params.decidedBy,
        action: "project_application.matched",
        entityType: "ProjectApplication",
        entityId: params.applicationId,
      },
    });

    await tx.notification.create({
      data: {
        userId: application.userId,
        type: "application_matched",
        title: "You've been matched to a project",
        body: "You can start now.",
        link: "/trainer/tasks",
      },
    });

    return updated;
  });
  later(() => notifyMatched(application.userId, application.projectId));
  return matched;
}

/** Declines a trainer's application to a project. Record-only — no assignment is touched. */
export async function rejectApplication(params: { applicationId: string; decidedBy: string; reason?: string }) {
  const application = await prisma.projectApplication.findUnique({ where: { id: params.applicationId } });
  if (!application) throw new AssignmentError("That application no longer exists.");
  if (application.status !== "APPLIED") {
    throw new AssignmentError("That application has already been decided.");
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.projectApplication.update({
      where: { id: params.applicationId },
      data: { status: "REJECTED", decidedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        actorId: params.decidedBy,
        action: "project_application.rejected",
        entityType: "ProjectApplication",
        entityId: params.applicationId,
        metadata: params.reason ? { reason: params.reason } : undefined,
      },
    });

    await tx.notification.create({
      data: {
        userId: application.userId,
        type: "application_rejected",
        title: "Application not matched",
        body: params.reason || "This project wasn't a match this time. Keep an eye on the marketplace for others.",
        link: "/trainer/projects",
      },
    });

    return updated;
  });
}

/**
 * A newly-approved trainer has passed the qualification exam, but that's
 * one test on one day — it says nothing about how they'll actually perform
 * across real, varied work. Until they've cleared this many submissions,
 * they get checked against gold tasks more often than the project's
 * configured rate, regardless of how low that rate is set.
 */
export const PROBATION_TASK_THRESHOLD = 20;
/** Floor on gold-task rate while a trainer is in probation. */
export const PROBATION_GOLD_RATE = 0.25;

/** Whether a trainer is still in their probation window, and how far along. */
export async function getProbationStatus(userId: string) {
  const tasksCompleted = await prisma.taskSubmission.count({ where: { submittedById: userId } });
  return {
    inProbation: tasksCompleted < PROBATION_TASK_THRESHOLD,
    tasksCompleted,
    tasksRemaining: Math.max(0, PROBATION_TASK_THRESHOLD - tasksCompleted),
    threshold: PROBATION_TASK_THRESHOLD,
  };
}

/** What a project can still spend, counting work already accepted or under way. Null when it has no budget. */
async function budgetLeft(tx: Prisma.TransactionClient, project: SpendingProject & { budgetCents: number | null }) {
  return project.budgetCents === null ? null : project.budgetCents - (await budgetUsed(project, tx));
}

type SpendingProject = { id: string; payPerTaskCents: number | null; organization: { feePercent: number | null } };

/** What a project has cost its client so far, our fee included, counting work under way. */
export async function budgetUsed(project: SpendingProject, tx: Prisma.TransactionClient = prisma) {
  const pay = project.payPerTaskCents ?? 0;
  // Our own check tasks are our cost, so they never eat into the client's budget.
  const checks = await tx.taskSubmission.findMany({ where: { task: { projectId: project.id, isGold: true } }, select: { id: true } });
  const [accepted, open, waiting] = await Promise.all([
    tx.earning.aggregate({ where: { projectId: project.id, status: { not: "REVERSED" }, OR: [{ submissionId: null }, { submissionId: { notIn: checks.map((c) => c.id) } }] }, _sum: { baseCents: true } }),
    tx.taskAssignment.count({ where: { task: { projectId: project.id, isGold: false }, completedAt: null } }),
    tx.taskSubmission.count({ where: { task: { projectId: project.id, isGold: false }, reviews: { none: {} } } }),
  ]);
  const trainerCost = (accepted._sum.baseCents ?? 0) + (open + waiting) * pay;
  return Math.round(trainerCost * (1 + (project.organization.feePercent ?? 0) / 100));
}

/** Puts tasks nobody finished in time back in the pool. */
async function releaseOverdue(tx: Prisma.TransactionClient, projectId: string) {
  const overdue = await tx.taskAssignment.findMany({
    where: { task: { projectId }, completedAt: null, dueAt: { lt: new Date() } },
    select: { id: true, taskId: true },
    take: 50,
  });
  if (overdue.length === 0) return;
  await tx.taskAssignment.deleteMany({ where: { id: { in: overdue.map((o) => o.id) }, completedAt: null } });
  for (const taskId of new Set(overdue.map((o) => o.taskId))) await settleTask(tx, taskId);
}

/**
 * Hands a trainer their next task on a project, or returns the one they
 * already have open.
 *
 * Gold tasks are mixed in at the project's configured rate and are
 * indistinguishable from real work in everything the trainer receives —
 * that's the entire point. A benchmark a trainer can spot measures how well
 * they recognise benchmarks, not how well they work.
 */
export async function assignNextTask(params: {
  userId: string;
  projectId: string;
}): Promise<{ taskId: string; wasGold: boolean } | null> {
  await assertCanAccessAssignments(params.userId);

  const eligibility = await checkProjectEligibility({
    userId: params.userId,
    projectId: params.projectId,
  });
  if (!eligibility.eligible) throw new AssignmentError(eligibility.reasons.join(" "));

  const assignment = await prisma.projectAssignment.findUnique({
    where: { projectId_userId: { projectId: params.projectId, userId: params.userId } },
  });
  if (!assignment || assignment.status !== "ACTIVE") {
    throw new AssignmentError("You're not assigned to this project.");
  }

  const project = await prisma.project.findUniqueOrThrow({
    where: { id: params.projectId },
    include: { organization: { select: { feePercent: true } } },
  });
  if (project.status !== "ACTIVE") throw new AssignmentError("This project is paused, so there are no new tasks right now.");
  const probation = await getProbationStatus(params.userId);

  // Decide gold-vs-real before looking at what's available, so the rate
  // reflects the configured policy rather than whatever happens to be in
  // the pool. A trainer still in probation gets checked at least as often
  // as the probation floor, even on a project configured with a lower
  // gold-task rate.
  const goldRate = probation.inProbation
    ? Math.max(project.goldTaskRate, PROBATION_GOLD_RATE)
    : project.goldTaskRate;
  const wantGold = Math.random() < goldRate;

  return prisma.$transaction(async (tx) => {
    // One hand-out at a time per project, so two people pressing the button
    // together can't overspend the budget or take the same last place.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`assign:${params.projectId}`}))`;
    await releaseOverdue(tx, params.projectId);

    const unfinished = await tx.taskAssignment.findFirst({
      where: { userId: params.userId, completedAt: null, task: { projectId: params.projectId } },
      select: { taskId: true, task: { select: { isGold: true } } },
      orderBy: { assignedAt: "asc" },
    });
    if (unfinished) return { taskId: unfinished.taskId, wasGold: unfinished.task.isGold };

    const left = await budgetLeft(tx, project);
    if (left !== null && left < Math.round((project.payPerTaskCents ?? 0) * (1 + (project.organization.feePercent ?? 0) / 100))) {
      throw new BudgetSpentError("This project has used its budget, so there are no new tasks right now.");
    }

    const pick = (isGold: boolean) =>
      tx.task.findFirst({
        where: {
          projectId: params.projectId,
          isGold,
          status: "UNASSIGNED",
          assignments: { none: { userId: params.userId } },
        },
        orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      });

    // Fall back to the other pool rather than leaving a trainer idle.
    const task = (await pick(wantGold)) ?? (await pick(!wantGold));
    if (!task) return null;

    await tx.taskAssignment.create({ data: { taskId: task.id, userId: params.userId, dueAt: taskDue() } });
    await settleTask(tx, task.id);
    return { taskId: task.id, wasGold: task.isGold };
  });
}

/** Languages a project needs that this trainer hasn't listed. */
function missingLanguages(needed: string[], known: string[]) {
  return needed.filter((l) => !known.some((k) => k.toLowerCase() === l.toLowerCase()));
}

/**
 * Lets a qualified applicant start at once: approved in the project's own
 * field, speaks its languages, and there's a place left. Anyone else waits
 * for a person to decide.
 */
export async function tryAutoMatch(applicationId: string): Promise<boolean> {
  const application = await prisma.projectApplication.findUnique({
    where: { id: applicationId },
    include: {
      project: { include: { _count: { select: { assignments: { where: { status: "ACTIVE" } } } } } },
      user: { select: { application: { select: { domain: true } }, trainerProfile: { select: { languages: { select: { language: { select: { code: true } } } } } } } },
    },
  });
  if (!application || application.status !== "APPLIED") return false;
  const { project, user } = application;
  const languages = user.trainerProfile?.languages.map((l) => l.language.code) ?? [];
  const fits =
    project.autoMatch &&
    project.status === "ACTIVE" &&
    project.securityLevel === "standard" &&
    user.application?.domain === project.domain &&
    missingLanguages(project.languages, languages.length ? languages : ["en"]).length === 0 &&
    project._count.assignments < project.positionsAvailable;
  if (!fits) return false;
  await matchApplication({ applicationId, decidedBy: null });
  return true;
}

/** Gold coverage for a project, for the client and admin quality views. */
export async function getGoldCoverage(projectId: string) {
  const [total, gold, results] = await Promise.all([
    prisma.task.count({ where: { projectId } }),
    prisma.task.count({ where: { projectId, isGold: true } }),
    prisma.goldTaskResult.findMany({
      where: { goldTask: { projectId } },
      select: { passed: true },
    }),
  ]);

  return {
    totalTasks: total,
    goldTasks: gold,
    goldShare: total > 0 ? gold / total : 0,
    evaluated: results.length,
    passRate: results.length ? results.filter((r) => r.passed).length / results.length : null,
  };
}
