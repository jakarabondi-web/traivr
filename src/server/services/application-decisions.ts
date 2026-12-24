import type { ApplicationStatus } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import {
  applicationApprovedEmail, applicationMoreInfoEmail, applicationRejectedEmail, applicationWaitlistedEmail,
} from "@/emails/application";

export type ApplicationDecision = "APPROVED" | "REJECTED" | "WAITLISTED" | "ADDITIONAL_INFO_REQUIRED";

/**
 * Writes a decision on an application: the status, the applicant's notice,
 * the audit entry and the email. Callers check permission and, for APPROVED,
 * that the applicant has actually passed (assertReadyForApplicationApproval)
 * before calling. One place, so approving from the Applications page and
 * "Pass and approve" from grading can't drift apart.
 */
export async function recordApplicationDecision(input: {
  application: { id: string; userId: string; user: { firstName: string; email: string } };
  decision: ApplicationDecision;
  message: string;
  actorId: string;
}) {
  const { application, decision, message, actorId } = input;

  await prisma.$transaction([
    prisma.application.update({
      where: { id: application.id },
      data: { status: decision as ApplicationStatus, reviewerMessage: message || null, decidedAt: new Date(), decidedBy: actorId },
    }),
    prisma.notification.create({
      data: {
        userId: application.userId,
        type: "application_decided",
        title:
          decision === "APPROVED"
            ? "Your application was approved"
            : decision === "ADDITIONAL_INFO_REQUIRED"
              ? "More information needed"
              : decision === "WAITLISTED"
                ? "You've been added to our waitlist"
                : "Application update",
        body: message || undefined,
        link: "/trainer/dashboard",
      },
    }),
    prisma.auditLog.create({
      data: { actorId, action: `application.${decision.toLowerCase()}`, entityType: "Application", entityId: application.id, metadata: { decision } },
    }),
  ]);

  const firstName = application.user.firstName;
  const mail =
    decision === "APPROVED"
      ? applicationApprovedEmail(firstName)
      : decision === "ADDITIONAL_INFO_REQUIRED"
        ? applicationMoreInfoEmail(firstName, message)
        : decision === "WAITLISTED"
          ? applicationWaitlistedEmail(firstName, message)
          : applicationRejectedEmail(firstName, message);

  await sendEmail({ to: application.user.email, ...mail });
}
