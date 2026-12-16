import type { Prisma } from "@prisma/client";

import { taskStatusFor, type WorkState } from "@/lib/tasks/task-state";

type Tx = Prisma.TransactionClient;

const FROM_DECISION = { APPROVED: "approved", REJECTED: "rejected", REVISION_REQUESTED: "revision", ESCALATED: "escalated" } as const;

/** Recomputes and stores a task's status. Call inside the transaction that changed any work on it. */
export async function settleTask(tx: Tx, taskId: string) {
  const task = await tx.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      status: true,
      project: { select: { consensusOverlap: true } },
      assignments: { select: { userId: true, completedAt: true } },
      submissions: {
        orderBy: [{ version: "desc" }, { submittedAt: "desc" }],
        select: {
          submittedById: true,
          adjudication: { select: { status: true, finalDecision: true } },
          reviews: { orderBy: { createdAt: "desc" }, take: 1, select: { decision: true } },
        },
      },
    },
  });

  const states = task.assignments.map((a): WorkState => {
    const latest = task.submissions.find((s) => s.submittedById === a.userId);
    if (!latest) return "open";
    const { adjudication } = latest;
    if (adjudication) return adjudication.status === "PENDING" || !adjudication.finalDecision ? "escalated" : FROM_DECISION[adjudication.finalDecision];
    const decision = latest.reviews[0]?.decision;
    return decision ? FROM_DECISION[decision] : "submitted";
  });

  const status = taskStatusFor(states, Math.max(1, task.project.consensusOverlap));
  if (status !== task.status) await tx.task.update({ where: { id: taskId }, data: { status } });
  return { status, completed: status === "APPROVED" && task.status !== "APPROVED" };
}

/** Days a trainer has for a task, and again for a revision. */
export const TASK_DAYS = 3;
export const taskDue = (now = Date.now()) => new Date(now + TASK_DAYS * 86_400_000);
