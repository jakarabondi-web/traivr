import { createHmac } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { postEarningApproved, postEarningReversed } from "@/server/services/ledger";

type Tx = Prisma.TransactionClient;

/**
 * A stable stand-in for a trainer, different for every client. Lets a client
 * measure agreement between people without learning who anyone is.
 */
export function annotatorId(organizationId: string, userId: string): string {
  return "ann_" + createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`${organizationId}:${userId}`).digest("hex").slice(0, 16);
}

/** Everything that follows from work being accepted: pay is owed and the client's dataset grows. Safe to repeat. */
export async function recordAcceptance(
  tx: Tx,
  submission: {
    id: string;
    submittedById: string;
    content: Prisma.JsonValue;
    task: {
      externalRef: string | null;
      payload: Prisma.JsonValue;
      isGold: boolean;
      project: { id: string; organizationId: string; name: string; taskType: string; payPerTaskCents: number | null };
    };
  },
  actorId: string
): Promise<void> {
  const { task } = submission;
  const { project } = task;

  const paid = await tx.earning.findFirst({ where: { submissionId: submission.id, status: { not: "REVERSED" } }, select: { id: true } });
  if (!paid) {
    const pay = project.payPerTaskCents ?? 0;
    const earning = await tx.earning.create({
      data: { userId: submission.submittedById, projectId: project.id, submissionId: submission.id, taskCount: 1, baseCents: pay, status: "APPROVED" },
    });
    // Money owed to a trainer enters the books the moment it exists.
    if (pay > 0) {
      await postEarningApproved(tx, {
        earningId: earning.id,
        userId: submission.submittedById,
        amountCents: pay,
        actorId,
        description: `Task approved on ${project.name}`,
      });
    }
  }

  // Benchmarks measure trainers. They were never the client's data.
  if (task.isGold) return;
  const dataset =
    (await tx.dataset.findFirst({ where: { projectId: project.id }, orderBy: { createdAt: "asc" }, select: { id: true } })) ??
    (await tx.dataset.create({
      data: { projectId: project.id, organizationId: project.organizationId, name: `${project.name}: accepted work` },
      select: { id: true },
    }));
  const content = {
    submission_id: submission.id,
    external_ref: task.externalRef,
    task_type: project.taskType,
    annotator_id: annotatorId(project.organizationId, submission.submittedById),
    input: task.payload,
    output: submission.content,
  } as Prisma.InputJsonValue;
  await tx.datasetItem.upsert({
    where: { submissionId: submission.id },
    create: { datasetId: dataset.id, submissionId: submission.id, content },
    update: { content },
  });
}

/** Undoes an acceptance that a lead reviewer overturned. The reversal stays visible in the trainer's history. */
export async function reverseAcceptance(
  tx: Tx,
  submission: { id: string; submittedById: string; task: { projectId: string } },
  actorId: string
): Promise<void> {
  await tx.datasetItem.deleteMany({ where: { submissionId: submission.id } });

  const open = { status: { in: ["APPROVED" as const, "PENDING_REVIEW" as const] }, payoutRequestId: null };
  const earning =
    (await tx.earning.findFirst({ where: { submissionId: submission.id, ...open } })) ??
    // Work accepted before earnings named their submission.
    (await tx.earning.findFirst({
      where: { userId: submission.submittedById, projectId: submission.task.projectId, submissionId: null, ...open },
      orderBy: { createdAt: "desc" },
    }));
  if (!earning) return;

  await tx.earning.update({ where: { id: earning.id }, data: { status: "REVERSED" } });
  const booked = await tx.ledgerTransaction.findUnique({
    where: { sourceType_sourceId_kind: { sourceType: "Earning", sourceId: earning.id, kind: "earning.approved" } },
  });
  // Never reverse money that was never recorded.
  if (booked) {
    await postEarningReversed(tx, {
      earningId: earning.id,
      userId: submission.submittedById,
      amountCents: earning.baseCents + earning.bonusCents + earning.adjustmentCents,
      actorId,
      description: "Earning reversed on adjudication (approval overturned)",
    });
  }
}
