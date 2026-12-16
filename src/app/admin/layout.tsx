import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { StaffTwoFactorGate } from "@/components/admin/staff-two-factor-gate";
import { AdminShell } from "@/components/admin/admin-shell";

function humanizeRole(role?: string) {
  if (!role) return "Staff";
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();

  if (process.env.NODE_ENV === "production" && session?.user) {
    const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { twoFactorEnabled: true } });
    if (!me?.twoFactorEnabled) return <StaffTwoFactorGate />;
  }

  const [pendingApplications, payoutQueue, pendingProjectApplications, identityQueue] = await Promise.all([
    prisma.application.count({ where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
    prisma.payoutRequest.count({ where: { status: { in: ["REQUESTED", "APPROVED"] } } }),
    prisma.projectApplication.count({ where: { status: "APPLIED" } }),
    prisma.identityVerification.count({ where: { provider: "manual", status: "PENDING" } }),
  ]);

  return (
    <AdminShell
      userName={session?.user?.name ?? "Admin"}
      userEmail={session?.user?.email ?? ""}
      roleLabel={humanizeRole(session?.user?.roles?.[0])}
      pendingApplications={pendingApplications}
      payoutQueue={payoutQueue}
      pendingProjectApplications={pendingProjectApplications}
      identityQueue={identityQueue}
    >
      {children}
    </AdminShell>
  );
}
