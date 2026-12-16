import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, BookOpen } from "lucide-react";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { getTrainerGate } from "@/server/services/trainer-gate";
import { PageHeader } from "@/components/shared/page-header";
import { GateBlocked } from "@/components/trainer/gate-banner";
import { PairwiseWorkspace, type PairwisePayload } from "@/components/tasks/pairwise-workspace";
import { CustomWorkspace } from "@/components/tasks/custom-workspace";
import { instructionsFor, schemaFor } from "@/lib/tasks/builtin-schemas";
import { NextTaskButton } from "@/components/trainer/next-task-button";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge-status";

export const metadata: Metadata = { title: "Task workspace" };

export default async function TaskWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { id } = await params;

  const gate = await getTrainerGate(session.user.id);
  if (!gate.canAccessAssignments) {
    return (
      <div className="space-y-6">
        <PageHeader title="Task workspace" />
        <GateBlocked gate={gate} />
      </div>
    );
  }

  const assignment = await prisma.taskAssignment.findUnique({
    where: { taskId_userId: { taskId: id, userId: session.user.id } },
    include: {
      task: {
        include: {
          project: { include: { rubrics: true } },
          submissions: {
            where: { submittedById: session.user.id },
            orderBy: { version: "desc" },
            take: 1,
            include: {
              reviews: { orderBy: { createdAt: "desc" }, take: 1, select: { decision: true, feedback: true } },
              adjudication: { select: { status: true, finalDecision: true, notes: true } },
            },
          },
        },
      },
    },
  });

  if (!assignment) notFound();

  const { task } = assignment;
  const latest = task.submissions[0];
  const readOnly = Boolean(assignment.completedAt);
  const isCustom = task.project.taskType === "CUSTOM";

  const payload = task.payload as Record<string, unknown>;
  const template = await prisma.taskTemplate.findFirst({ where: { projectId: task.projectId }, orderBy: { createdAt: "asc" } });
  const schema = schemaFor(task.project.taskType, template, payload);
  const instructions = instructionsFor(task.project.taskType, template);

  // The latest word on this work: a lead reviewer's ruling beats a review.
  const ruling = latest?.adjudication?.status === "RESOLVED" ? latest.adjudication : null;
  const decision = ruling?.finalDecision ?? latest?.reviews[0]?.decision;
  const feedback = ruling?.notes ?? latest?.reviews[0]?.feedback;
  const status = readOnly ? (decision ?? "SUBMITTED") : decision === "REVISION_REQUESTED" ? "REVISION_REQUESTED" : "IN_PROGRESS";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/trainer/tasks"><ArrowLeft className="size-4" /> All tasks</Link>
        </Button>
        <StatusBadge status={status} />
        {readOnly ? <div className="ml-auto"><NextTaskButton projectId={task.projectId} /></div> : null}
      </div>

      <PageHeader
        title={task.project.name}
        description={`Task ${task.id.slice(0, 8)} · ${task.project.taskType.replace(/_/g, " ").toLowerCase()}`}
      />

      {feedback && decision ? (
        <div role="status" className={decision === "APPROVED" ? "rounded-xl border border-success/40 bg-success/10 p-4" : "rounded-xl border border-warning/50 bg-warning/10 p-4"}>
          <p className="text-sm font-medium">
            {decision === "REVISION_REQUESTED" ? "Change this, then submit again" : decision === "REJECTED" ? "Not accepted" : "Reviewer's note"}
          </p>
          <p className="mt-1 whitespace-pre-wrap text-sm">{feedback}</p>
        </div>
      ) : null}

      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <BookOpen className="size-4 text-primary" /> Instructions
        </p>
        <p className="mt-1.5 whitespace-pre-wrap text-sm text-muted-foreground">{instructions}</p>
      </div>

      {schema ? (
        <CustomWorkspace
          taskId={task.id}
          key={latest?.id ?? "new"}
          schema={schema}
          payload={payload}
          readOnly={readOnly}
          existing={
            latest ? (latest.content as { responses?: Record<string, unknown> }).responses : undefined
          }
        />
      ) : isCustom ? (
        <p className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-warning-foreground">
          This project&apos;s task schema is missing or invalid — contact support before working on it.
        </p>
      ) : (
        <PairwiseWorkspace
          key={latest?.id ?? "new"}
          taskId={task.id}
          payload={task.payload as unknown as PairwisePayload}
          readOnly={readOnly}
          existing={
            latest
              ? (latest.content as { preferred?: string; confidence?: number; justification?: string; scores?: Record<string, number> })
              : undefined
          }
        />
      )}
    </div>
  );
}
