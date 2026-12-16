"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";

import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { identityWaitingEmail } from "@/emails/identity";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { clientIpFromHeaders } from "@/lib/security/geolocation";
import { scannerFor } from "@/server/services/identity-scan-access";
import { ManualVerificationError, submitManualVerification } from "@/server/services/manual-identity-verification";

export type ActionState = {
  status: "idle" | "success" | "error" | "retake";
  message?: string;
  /** With "retake": what to fix, one line per photo. */
  advice?: string[];
};

export async function submitManualVerificationAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const text = (key: string) => {
    const v = formData.get(key);
    return typeof v === "string" && v !== "" ? v : null;
  };
  const token = text("handoff");
  const who = await scannerFor(token);
  if (!who) {
    return { status: "error", message: token ? "This link has run out. Show a new code on your computer and scan it again." : "You've been signed out. Sign in and try again." };
  }

  const documentFile = formData.get("document");
  const selfieFile = formData.get("selfie");
  const backFile = formData.get("documentBack");
  const consented = formData.get("consent") === "true";

  if (!(documentFile instanceof File) || documentFile.size === 0) {
    return { status: "error", message: "Attach a photo of your government-issued ID." };
  }
  if (!(selfieFile instanceof File) || selfieFile.size === 0) {
    return { status: "error", message: "Attach a selfie." };
  }
  if (!consented) {
    return { status: "error", message: "Consent is required to submit for manual review." };
  }

  // Each try runs the photo checks, which are the costliest thing here.
  const limited = await checkRateLimit({ bucket: "identity-submit", id: who.id, limit: 12, windowMs: 3_600_000 });
  if (!limited.ok) return { status: "error", message: "Too many tries. Please wait an hour and try again." };

  const h = await headers();
  const ip = clientIpFromHeaders(h) ?? undefined;

  let result: Awaited<ReturnType<typeof submitManualVerification>>;
  try {
    result = await submitManualVerification({
      userId: who.id,
      documentFile,
      selfieFile,
      documentBackFile: backFile instanceof File && backFile.size > 0 ? backFile : null,
      documentScanned: formData.get("documentScanned") === "true",
      turnFiles: formData.getAll("turn").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 4),
      note: text("note"),
      sendAnyway: formData.get("sendAnyway") === "true",
      idFaceTried: formData.get("idFaceTried") === "true",
      consentVersion: "manual-v5",
      ipAddress: ip,
    });
  } catch (err) {
    if (err instanceof ManualVerificationError) return { status: "error", message: err.message };
    throw err;
  }

  if (result.status === "retake") return { status: "retake", advice: result.advice };

  const { finish } = result;
  after(async () => {
    await finish();
    await tellReviewers(who.id);
  });

  revalidatePath("/trainer/verification");
  return {
    status: "success",
    message: "Submitted for review. A team member will look at this — typically within a few business days.",
  };
}

/** One email per busy spell, not one per trainer. */
async function tellReviewers(userId: string) {
  const recent = await prisma.identityVerification.count({
    where: {
      provider: "manual",
      status: "PENDING",
      userId: { not: userId },
      submittedAt: { gt: new Date(Date.now() - 3_600_000) },
    },
  });
  if (recent > 0) return;
  const admins = await prisma.user.findMany({
    where: { status: "ACTIVE", roles: { some: { role: { key: "SUPER_ADMIN" } } } },
    select: { email: true },
    take: 5,
  });
  await Promise.all(
    admins.map((a) =>
      sendEmail({ to: a.email, ...identityWaitingEmail() }).catch((err) =>
        console.error("[identity] reviewer email failed:", err)
      )
    )
  );
}
