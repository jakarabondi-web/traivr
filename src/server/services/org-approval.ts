import type { ProjectStatus } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { later } from "@/lib/later";
import { sendEmail } from "@/lib/email/client";
import { companyApprovedEmail } from "@/emails/trainer";
import { dispatchWebhookEvent } from "@/server/services/webhooks";

export class OrgApprovalError extends Error {}

/**
 * Where a project goes when a client launches it. Trainers are owed money as
 * soon as work is accepted, so only companies we've approved open projects.
 */
export async function launchStatus(organizationId: string): Promise<Extract<ProjectStatus, "ACTIVE" | "PENDING_SETUP">> {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { status: true } });
  return org.status === "ACTIVE" ? "ACTIVE" : "PENDING_SETUP";
}

/** Approves a company at an agreed fee and opens every project it has waiting. */
export async function approveOrganization(params: { organizationId: string; feePercent: number; actorId: string }) {
  const opened = await prisma.$transaction(async (tx) => {
    const org = await tx.organization.findUnique({ where: { id: params.organizationId }, select: { status: true } });
    if (!org) throw new OrgApprovalError("That company no longer exists.");
    if (org.status === "CLOSED") throw new OrgApprovalError("That company's account is closed.");
    await tx.organization.update({ where: { id: params.organizationId }, data: { status: "ACTIVE", feePercent: params.feePercent } });
    const waiting = await tx.project.findMany({ where: { organizationId: params.organizationId, status: "PENDING_SETUP" }, select: { id: true, name: true } });
    await tx.project.updateMany({ where: { id: { in: waiting.map((p) => p.id) } }, data: { status: "ACTIVE", startDate: new Date() } });
    await tx.auditLog.create({
      data: { actorId: params.actorId, organizationId: params.organizationId, action: "org.approved", entityType: "Organization", entityId: params.organizationId, metadata: { feePercent: params.feePercent, projectsOpened: waiting.length } },
    });
    return { first: org.status !== "ACTIVE", projects: waiting };
  });
  for (const p of opened.projects) later(() => dispatchWebhookEvent(params.organizationId, "project.live", { project_id: p.id, name: p.name }));
  if (opened.first) later(() => tellAdmins(params.organizationId));
  return { projectsOpened: opened.projects.length };
}

async function tellAdmins(organizationId: string) {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true, members: { where: { role: "ADMIN" }, select: { user: { select: { id: true, email: true, firstName: true } } } } },
  });
  for (const { user } of org.members) {
    await prisma.notification.create({ data: { userId: user.id, type: "org_approved", title: `${org.name} is approved`, body: "Your projects can open to trainers.", link: "/client/projects" } });
    await sendEmail({ to: user.email, ...companyApprovedEmail(user.firstName, org.name) });
  }
}

/** Stops a company's projects. Work already handed out can still be finished and is still paid. */
export async function suspendOrganization(params: { organizationId: string; actorId: string }) {
  await prisma.$transaction([
    prisma.organization.update({ where: { id: params.organizationId }, data: { status: "SUSPENDED" } }),
    prisma.project.updateMany({ where: { organizationId: params.organizationId, status: "ACTIVE" }, data: { status: "PENDING_SETUP" } }),
    prisma.auditLog.create({ data: { actorId: params.actorId, organizationId: params.organizationId, action: "org.suspended", entityType: "Organization", entityId: params.organizationId } }),
  ]);
}
