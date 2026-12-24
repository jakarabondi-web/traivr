import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { StaffTwoFactorGate } from "@/components/admin/staff-two-factor-gate";
import { TEST_ACCOUNT_WHERE } from "@/lib/utils/test-account";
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

  const [pendingApplications, payoutQueue, pendingProjectApplications, identityQueue, gradingQueue] = await Promise.all([
    // Real applicants only, so the badge matches the Applications page.
    prisma.application.count({ where: { status: { in: ["SUBMITTED", "UNDER_REVIEW", "ADDITIONAL_INFO_REQUIRED"] }, user: { deletedAt: null, NOT: TEST_ACCOUNT_WHERE } } }),
    prisma.payoutRequest.count({ where: { status: { in: ["REQUESTED", "APPROVED"] } } }),
    prisma.projectApplication.count({ where: { status: "APPLIED" } }),
    prisma.identityVerification.count({ where: { provider: "manual", status: "PENDING" } }),
    // People with an exam waiting to be graded, not exams: one person can hand in two.
    prisma.assessmentAttempt.findMany({ where: { status: "UNDER_REVIEW", user: { deletedAt: null, NOT: TEST_ACCOUNT_WHERE } }, select: { userId: true }, distinct: ["userId"] }).then((r) => r.length),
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
      gradingQueue={gradingQueue}
    >
      {children}
    </AdminShell>
  );
}
