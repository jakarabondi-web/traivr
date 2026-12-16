import { prisma } from "@/lib/db/prisma";
import { ADMIN_ROLES } from "@/lib/permissions/roles";

export const ACCESS_REVIEW_DAYS = 90;

/** Everyone who can reach staff screens or review work, with what an access review looks at. */
export async function staffAccess() {
  const users = await prisma.user.findMany({
    where: { deletedAt: null, roles: { some: { role: { key: { in: [...ADMIN_ROLES, "REVIEWER", "LEAD_REVIEWER"] } } } } },
    select: { id: true, firstName: true, lastName: true, email: true, status: true, twoFactorEnabled: true, lastLoginAt: true, roles: { select: { role: { select: { key: true } } } } },
    orderBy: { email: "asc" },
  });
  return users.map((u) => ({ ...u, roles: u.roles.map((r) => r.role.key) }));
}

export async function lastAccessReview() {
  return prisma.auditLog.findFirst({ where: { action: "access.reviewed" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, actorId: true } });
}

/** Keeps a dated record of who had access and who checked it. This is the evidence an auditor asks for. */
export async function recordAccessReview(actorId: string) {
  const staff = await staffAccess();
  await prisma.auditLog.create({
    data: {
      actorId,
      action: "access.reviewed",
      entityType: "Platform",
      entityId: "staff",
      metadata: { people: staff.map((s) => ({ id: s.id, email: s.email, roles: s.roles, status: s.status, twoStep: s.twoFactorEnabled })) },
    },
  });
}
