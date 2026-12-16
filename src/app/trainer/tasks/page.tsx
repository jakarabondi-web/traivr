import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ListChecks } from "lucide-react";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { getTrainerGate } from "@/server/services/trainer-gate";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { GateBlocked } from "@/components/trainer/gate-banner";
import { NextTaskButton } from "@/components/trainer/next-task-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge-status";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "My tasks" };

export default async function TasksPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const gate = await getTrainerGate(session.user.id);
  if (!gate.canAccessAssignments) {
    return (
      <div className="space-y-6">
        <PageHeader title="My tasks" />
        <GateBlocked gate={gate} />
      </div>
    );
  }

  const [assignments, mine] = await Promise.all([
    prisma.taskAssignment.findMany({
      where: { userId: session.user.id },
      include: {
        task: {
          include: {
            project: true,
            submissions: { where: { submittedById: session.user.id }, orderBy: { version: "desc" }, take: 1, select: { reviews: { orderBy: { createdAt: "desc" }, take: 1, select: { decision: true } } } },
          },
        },
      },
      // Open work first.
      orderBy: [{ completedAt: { sort: "desc", nulls: "first" } }, { dueAt: "asc" }],
      take: 100,
    }),
    prisma.projectAssignment.findMany({
      where: { userId: session.user.id, status: "ACTIVE", project: { status: "ACTIVE" } },
      include: { project: { select: { id: true, name: true, payPerTaskCents: true } } },
      orderBy: { assignedAt: "desc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="My tasks" description="Tasks assigned to you across all your projects." />
      {mine.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Your projects</CardTitle></CardHeader>
          <CardContent className="divide-y divide-border pb-4">
            {mine.map(({ project }) => {
              const open = assignments.some((a) => !a.completedAt && a.task.projectId === project.id);
              return (
                <div key={project.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-medium">{project.name}</p>
                    <p className="text-xs text-muted-foreground">${((project.payPerTaskCents ?? 0) / 100).toFixed(2)} per accepted task</p>
                  </div>
                  <NextTaskButton projectId={project.id} label={open ? "Continue" : "Get next task"} />
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="pt-6 pb-6">
          {assignments.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              title="No tasks yet"
              description={mine.length > 0 ? "Press Get next task above to start." : "Join a project first. Then you can get tasks here."}
              action={mine.length > 0 ? undefined : <Button size="sm" asChild><Link href="/trainer/projects">Browse projects</Link></Button>}
            />
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Task</TableHead><TableHead>Project</TableHead>
                <TableHead>Due</TableHead><TableHead>Status</TableHead><TableHead></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {assignments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-mono text-xs">{a.taskId.slice(0, 8)}</TableCell>
                    <TableCell className="font-medium">{a.task.project.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{a.dueAt?.toLocaleDateString() ?? "—"}</TableCell>
                    <TableCell><StatusBadge status={a.task.submissions[0]?.reviews[0]?.decision ?? (a.completedAt ? "SUBMITTED" : "IN_PROGRESS")} /></TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant={a.completedAt ? "outline" : "default"} asChild>
                        <Link href={`/trainer/tasks/${a.taskId}`}>{a.completedAt ? "View" : "Work on it"}</Link>
                      </Button>
                    </TableCell>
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
