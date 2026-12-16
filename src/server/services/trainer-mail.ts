import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { matchedEmail, revisionEmail } from "@/emails/trainer";

const person = (id: string) => prisma.user.findUnique({ where: { id }, select: { email: true, firstName: true } });

export async function notifyMatched(userId: string, projectId: string): Promise<void> {
  const [user, project] = await Promise.all([person(userId), prisma.project.findUnique({ where: { id: projectId }, select: { name: true } })]);
  if (user && project) await sendEmail({ to: user.email, ...matchedEmail(user.firstName, project.name) });
}

export async function notifyRevision(userId: string, taskId: string, feedback: string): Promise<void> {
  const user = await person(userId);
  if (user) await sendEmail({ to: user.email, ...revisionEmail(user.firstName, taskId, feedback) });
}
