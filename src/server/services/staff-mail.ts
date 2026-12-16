import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { staffAlertEmail } from "@/emails/trainer";

/** Emails everyone who runs the platform, and leaves a notification beside it. */
export async function alertStaff(title: string, text: string, link: string): Promise<void> {
  const staff = await prisma.user.findMany({
    where: { status: "ACTIVE", roles: { some: { role: { key: { in: ["SUPER_ADMIN", "OPERATIONS_MANAGER"] } } } } },
    select: { id: true, email: true },
  });
  await prisma.notification.createMany({ data: staff.map((s) => ({ userId: s.id, type: "staff_alert", title, body: text.slice(0, 500), link })) });
  const sent = await Promise.allSettled(staff.map((s) => sendEmail({ to: s.email, ...staffAlertEmail(title, text, link) })));
  for (const r of sent) if (r.status === "rejected") console.error("[staff-mail]", r.reason instanceof Error ? r.reason.message : r.reason);
}
