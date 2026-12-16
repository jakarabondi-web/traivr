"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import type { Prisma } from "@prisma/client";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { assertCanAccessAssignments, GateError } from "@/server/services/trainer-gate";
import { schemaFor } from "@/lib/tasks/builtin-schemas";
import { settleTask } from "@/server/services/task-state";
import { AssignmentError, assignNextTask, BudgetSpentError } from "@/server/services/assignment";
import { checkSubmissionSimilarity } from "@/server/services/plagiarism";
import {
  customResponseText,
  validateCustomResponses,
} from "@/lib/tasks/custom-schema";

export type ActionState = { status: "idle" | "success" | "error"; message?: string };

/** Saves the work and closes the assignment together. Null when it was already closed, such as by a double click. */
async function saveSubmission(args: { data: Prisma.TaskSubmissionUncheckedCreateInput }, assignmentId: string) {
  return prisma.$transaction(async (tx) => {
    const closed = await tx.taskAssignment.updateMany({ where: { id: assignmentId, completedAt: null }, data: { completedAt: new Date() } });
    if (closed.count === 0) return null;
    const created = await tx.taskSubmission.create(args);
    await settleTask(tx, args.data.taskId);
    return created;
  });
}

/** Tells the client once a day, at most, that a project has run out of money. */
async function tellClientBudgetSpent(projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { name: true, organization: { select: { members: { where: { role: "ADMIN" }, select: { userId: true } } } } },
  });
  if (!project) return;
  const link = `/client/projects/${projectId}`;
  const recent = await prisma.notification.findFirst({ where: { type: "budget_spent", link, createdAt: { gt: new Date(Date.now() - 86_400_000) } }, select: { id: true } });
  if (recent) return;
  await prisma.notification.createMany({
    data: project.organization.members.map((m) => ({ userId: m.userId, type: "budget_spent", title: "Project budget used up", body: `${project.name} has no budget left, so no new tasks are being handed out.`, link })),
  });
}

/** Opens the trainer's next task on a project they're matched to. */
export async function getNextTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  const projectId = String(formData.get("projectId") ?? "");

  let next;
  try {
    next = await assignNextTask({ userId: session.user.id, projectId });
  } catch (err) {
    if (err instanceof BudgetSpentError) await tellClientBudgetSpent(projectId);
    if (err instanceof GateError || err instanceof AssignmentError) return { status: "error", message: err.message };
    throw err;
  }
  revalidatePath("/trainer/tasks");
  if (!next) return { status: "success", message: "No tasks are waiting right now. Check back soon." };
  redirect(`/trainer/tasks/${next.taskId}`);
}

const submitSchema = z.object({
  taskId: z.string().uuid(),
  preferred: z.enum(["A", "B"]),
  confidence: z.coerce.number().int().min(1).max(5),
  justification: z.string().min(20, "Explain your choice in at least 20 characters."),
  durationSeconds: z.coerce.number().int().min(0),
});

export async function submitTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };

  try {
    await assertCanAccessAssignments(session.user.id);
  } catch (err) {
    if (err instanceof GateError) return { status: "error", message: err.message };
    throw err;
  }

  const parsed = submitSchema.safeParse({
    taskId: formData.get("taskId"),
    preferred: formData.get("preferred"),
    confidence: formData.get("confidence"),
    justification: formData.get("justification"),
    durationSeconds: formData.get("durationSeconds"),
  });
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Check your submission." };
  }

  const { taskId, preferred, confidence, justification, durationSeconds } = parsed.data;

  // The trainer must actually hold this assignment — never trust the task id
  // from the form alone.
  const assignment = await prisma.taskAssignment.findUnique({
    where: { taskId_userId: { taskId, userId: session.user.id } },
    include: { task: true },
  });
  if (!assignment) return { status: "error", message: "This task isn't assigned to you." };
  if (assignment.completedAt) return { status: "error", message: "You've already submitted this task." };

  const scores: Record<string, number> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("score_")) scores[key.slice(6)] = Number(value);
  }

  const flags = {
    safety: formData.get("flag_safety") === "on",
    factuality: formData.get("flag_factuality") === "on",
    citation: formData.get("flag_citation") === "on",
  };

  const priorVersions = await prisma.taskSubmission.count({ where: { taskId, submittedById: session.user.id } });

  if (Object.keys(scores).length < 6 || Object.values(scores).some((n) => !Number.isInteger(n) || n < 1 || n > 5)) {
    return { status: "error", message: "Score every line of the rubric from 1 to 5." };
  }

  const created = await saveSubmission({
      data: {
        taskId,
        submittedById: session.user.id,
        content: { preferred, confidence, justification, scores, flags },
        durationSeconds,
        version: priorVersions + 1,
      },
    }, assignment.id);
  if (!created) return { status: "error", message: "You've already submitted this task." };

  // Best-effort: a plagiarism check that fails shouldn't block a submission
  // that's already recorded. It runs after the transaction commits so it
  // has other trainers' committed submissions to compare against, not a
  // stale snapshot from before this one landed.
  await checkSubmissionSimilarity({
    submissionId: created.id,
    taskId,
    submittedById: session.user.id,
    justification,
  }).catch(() => null);

  revalidatePath("/trainer/tasks");
  revalidatePath(`/trainer/tasks/${taskId}`);
  return { status: "success", message: "Submitted. It's now queued for review." };
}

const customSubmitSchema = z.object({
  taskId: z.string().uuid(),
  durationSeconds: z.coerce.number().int().min(0),
});

/**
 * Submission path for every task type with a schema-driven screen. The
 * response fields come from that schema, so validation happens against it
 * rather than a fixed zod shape — the browser's controls enforce the same rules,
 * but the browser is a convenience, not a boundary.
 */
export async function submitCustomTask(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };

  try {
    await assertCanAccessAssignments(session.user.id);
  } catch (err) {
    if (err instanceof GateError) return { status: "error", message: err.message };
    throw err;
  }

  const parsed = customSubmitSchema.safeParse({
    taskId: formData.get("taskId"),
    durationSeconds: formData.get("durationSeconds"),
  });
  if (!parsed.success) {
    return { status: "error", message: "Check your submission." };
  }
  const { taskId, durationSeconds } = parsed.data;

  const assignment = await prisma.taskAssignment.findUnique({
    where: { taskId_userId: { taskId, userId: session.user.id } },
    include: { task: { include: { project: true } } },
  });
  if (!assignment) return { status: "error", message: "This task isn't assigned to you." };
  if (assignment.completedAt) return { status: "error", message: "You've already submitted this task." };
  const template = await prisma.taskTemplate.findFirst({
    where: { projectId: assignment.task.projectId },
    orderBy: { createdAt: "asc" },
  });
  const payload = assignment.task.payload as Record<string, unknown>;
  const schema = schemaFor(assignment.task.project.taskType, template);
  if (!schema) return { status: "error", message: "This project's task schema is missing." };

  // Response inputs arrive as field_<key> — collected into a map keyed the
  // way the schema names them, then validated against it.
  const values: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("field_")) values[key.slice(6)] = value;
  }

  const validated = validateCustomResponses(schema, values, payload);
  if (!validated.ok) {
    return { status: "error", message: validated.errors[0]?.message ?? "Check your responses." };
  }

  const priorVersions = await prisma.taskSubmission.count({ where: { taskId, submittedById: session.user.id } });

  const created = await saveSubmission({
      data: {
        taskId,
        submittedById: session.user.id,
        content: { responses: validated.responses } as Prisma.InputJsonValue,
        durationSeconds,
        version: priorVersions + 1,
      },
    }, assignment.id);
  if (!created) return { status: "error", message: "You've already submitted this task." };

  const freeText = customResponseText(schema, validated.responses);
  if (freeText) {
    await checkSubmissionSimilarity({
      submissionId: created.id,
      taskId,
      submittedById: session.user.id,
      justification: freeText,
    }).catch(() => null);
  }

  revalidatePath("/trainer/tasks");
  revalidatePath(`/trainer/tasks/${taskId}`);
  return { status: "success", message: "Submitted. It's now queued for review." };
}
