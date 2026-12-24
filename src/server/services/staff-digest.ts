import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { staffDigestEmail } from "@/emails/trainer";
import { TEST_ACCOUNT_WHERE } from "@/lib/utils/test-account";
import { getTrainerStages } from "@/server/services/trainer-gate";

const DAY = 86_400_000;
const real = { deletedAt: null, status: "ACTIVE" as const, NOT: TEST_ACCOUNT_WHERE };
const STUCK = ["application_not_started", "assessment_required", "readiness_required", "identity_required"];

/** What is waiting on staff right now. Real accounts only. */
export async function staffDigestLines(now = Date.now()) {
  const [newApplicants, grading, pending, idChecks, trainers] = await Promise.all([
    prisma.application.count({ where: { submittedAt: { gt: new Date(now - DAY) }, user: real } }),
    prisma.assessmentAttempt.findMany({ where: { status: "UNDER_REVIEW", user: real }, select: { userId: true }, distinct: ["userId"] }),
    prisma.application.findMany({ where: { status: { in: ["SUBMITTED", "UNDER_REVIEW"] }, user: real }, select: { userId: true } }),
    prisma.identityVerification.count({ where: { provider: "manual", status: "PENDING", user: real } }),
    prisma.trainerProfile.findMany({ where: { user: real }, select: { user: { select: { id: true, createdAt: true, lastLoginAt: true } } }, take: 2000 }),
  ]);
  const stages = await getTrainerStages([...new Set([...pending.map((p) => p.userId), ...trainers.map((t) => t.user.id)])]);
  // "under_review" without an exam still to grade = everything is in, only the decision is left.
  const gradingIds = new Set(grading.map((g) => g.userId));
  const readyToApprove = pending.filter((p) => stages.get(p.userId) === "under_review" && !gradingIds.has(p.userId)).length;
  const stuck = trainers.filter((t) => {
    const last = Math.max(t.user.createdAt.getTime(), t.user.lastLoginAt?.getTime() ?? 0);
    return STUCK.includes(stages.get(t.user.id) ?? "") && now - last >= 2 * DAY;
  }).length;

  return [
    { count: grading.length, text: `applicant${grading.length === 1 ? "" : "s"} with an exam waiting for you to grade`, path: "/admin/assessments" },
    { count: readyToApprove, text: `application${readyToApprove === 1 ? "" : "s"} ready for your decision`, path: "/admin/applications?view=ready" },
    { count: idChecks, text: `ID check${idChecks === 1 ? "" : "s"} to review`, path: "/admin/identity" },
    { count: newApplicants, text: `new application${newApplicants === 1 ? "" : "s"} in the last 24 hours`, path: "/admin/applications" },
    { count: stuck, text: `trainer${stuck === 1 ? "" : "s"} stuck for 2 days or more`, path: "/admin/trainers?view=stuck" },
  ];
}

/** Daily. Sends nothing when nothing is waiting. */
export async function sendStaffDigest(): Promise<{ sent: number; waiting: number }> {
  const lines = (await staffDigestLines()).filter((l) => l.count > 0);
  const waiting = lines.reduce((n, l) => n + l.count, 0);
  if (waiting === 0) return { sent: 0, waiting };
  const staff = await prisma.user.findMany({
    where: { ...real, roles: { some: { role: { key: { in: ["SUPER_ADMIN", "OPERATIONS_MANAGER"] } } } } },
    select: { email: true },
  });
  const results = await Promise.allSettled(staff.map((s) => sendEmail({ to: s.email, ...staffDigestEmail(lines) })));
  for (const r of results) if (r.status === "rejected") console.error("[staff-digest]", r.reason instanceof Error ? r.reason.message : r.reason);
  return { sent: results.filter((r) => r.status === "fulfilled").length, waiting };
}
