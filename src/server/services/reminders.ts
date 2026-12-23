import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { reminderEmail } from "@/emails/trainer";
import { getTrainerGate } from "@/server/services/trainer-gate";

const DAY = 86_400_000;
/** Days of quiet before the first and second reminder for a step. */
const WAITS = [2, 7];
const MAX_EMAILS = 80;

/**
 * Emails trainers who stopped part way: twice at most for each step, and
 * never anyone who has been quiet for over a month.
 */
export async function sendOnboardingReminders(now = Date.now()): Promise<{ checked: number; sent: number }> {
  const people = await prisma.user.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      roles: { some: { role: { key: "TRAINER" } } },
      createdAt: { gt: new Date(now - 45 * DAY), lt: new Date(now - WAITS[0]! * DAY) },
      OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: new Date(now - DAY) } }],
      NOT: { identityVerification: { status: { in: ["PENDING", "VERIFIED"] } } },
    },
    select: { id: true, email: true, firstName: true, createdAt: true, lastLoginAt: true, application: { select: { submittedAt: true, decidedAt: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });

  let sent = 0;
  for (const p of people) {
    if (sent >= MAX_EMAILS) break;
    const gate = await getTrainerGate(p.id);
    if (!reminderEmail(gate.stage, p.firstName)) continue;
    const moved = Math.max(...[p.createdAt, p.lastLoginAt, p.application?.submittedAt, p.application?.decidedAt].map((d) => d?.getTime() ?? 0));
    const quiet = (now - moved) / DAY;
    if (quiet > 31) continue;
    const already = await prisma.onboardingReminder.count({ where: { userId: p.id, stage: gate.stage } });
    if (already >= WAITS.length || quiet < WAITS[already]!) continue;
    // Claimed before sending, so two runs at once can't both email.
    const claimed = await prisma.onboardingReminder.createMany({ data: [{ userId: p.id, stage: gate.stage, step: already }], skipDuplicates: true });
    if (claimed.count === 0) continue;
    try {
      await sendEmail({ to: p.email, ...reminderEmail(gate.stage, p.firstName)! });
      sent++;
    } catch (err) {
      console.error("[reminders]", err instanceof Error ? err.message : err);
    }
  }
  return { checked: people.length, sent };
}

export type ManualReminderResult = { userId: string; ok: boolean; reason?: string };

/** A reminder an admin sends by hand. Once a day at most per person, and only for steps the trainer can act on. */
export async function sendReminderNow(userId: string, actorId: string, now = Date.now()): Promise<ManualReminderResult> {
  const p = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, firstName: true, status: true, deletedAt: true } });
  if (!p || p.deletedAt || p.status !== "ACTIVE") return { userId, ok: false, reason: "Account isn't active" };
  const gate = await getTrainerGate(userId);
  const mail = reminderEmail(gate.stage, p.firstName);
  if (!mail) return { userId, ok: false, reason: "Nothing for them to do at this step" };
  const recent = await prisma.onboardingReminder.findFirst({ where: { userId, sentAt: { gt: new Date(now - DAY) } }, select: { id: true } });
  if (recent) return { userId, ok: false, reason: "Already reminded in the last 24 hours" };
  const step = await prisma.onboardingReminder.count({ where: { userId, stage: gate.stage } });
  const claimed = await prisma.onboardingReminder.createMany({ data: [{ userId, stage: gate.stage, step }], skipDuplicates: true });
  if (claimed.count === 0) return { userId, ok: false, reason: "Already being reminded" };
  try {
    await sendEmail({ to: p.email, ...mail });
  } catch (err) {
    await prisma.onboardingReminder.deleteMany({ where: { userId, stage: gate.stage, step } });
    console.error("[reminders] manual", err instanceof Error ? err.message : err);
    return { userId, ok: false, reason: "Email couldn't be sent" };
  }
  await prisma.auditLog.create({ data: { actorId, action: "trainer.reminder_sent", entityType: "User", entityId: userId, metadata: { stage: gate.stage } } });
  return { userId, ok: true };
}
