"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { identityWaitingEmail } from "@/emails/identity";
import { ISSUING_COUNTRY_CODES } from "@/lib/identity/review/countries";
import { IDENTITY_DOCUMENTS } from "@/lib/identity/review/documents";
import { normaliseDocumentNumber } from "@/lib/identity/review/document-hash";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { clientIpFromHeaders } from "@/lib/security/geolocation";
import { ManualVerificationError, submitManualVerification } from "@/server/services/manual-identity-verification";

export type ActionState = {
  status: "idle" | "success" | "error" | "retake";
  message?: string;
  /** With "retake": what to fix, one line per photo. */
  advice?: string[];
};

const details = z
  .object({
    country: z.string().refine((c) => ISSUING_COUNTRY_CODES.has(c), "Choose the country that issued your ID."),
    number: z
      .string()
      .trim()
      .max(40)
      .refine((n) => normaliseDocumentNumber(n).length >= 5, "Enter the full number on your ID."),
    expires: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((d) => !Number.isNaN(Date.parse(d)), "Check the expiry date.")
      .nullable(),
    noExpiry: z.boolean(),
  })
  .refine((d) => d.noExpiry || d.expires, "Enter the expiry date, or tick that your ID has none.")
  .refine((d) => d.noExpiry || !d.expires || new Date(`${d.expires}T23:59:59Z`) > new Date(), "This ID has expired. Use one that is still valid.");

export async function submitManualVerificationAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };

  const documentFile = formData.get("document");
  const selfieFile = formData.get("selfie");
  const backFile = formData.get("documentBack");
  const kind = IDENTITY_DOCUMENTS.find(([key]) => key === formData.get("documentType"))?.[0] ?? null;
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

  const parsed = details.safeParse({
    country: formData.get("country") ?? "",
    number: formData.get("number") ?? "",
    expires: formData.get("expires") || null,
    noExpiry: formData.get("noExpiry") === "true",
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check your ID details." };

  // Each try runs the photo checks, which are the costliest thing here.
  const limited = await checkRateLimit({ bucket: "identity-submit", id: session.user.id, limit: 12, windowMs: 3_600_000 });
  if (!limited.ok) return { status: "error", message: "Too many tries. Please wait an hour and try again." };

  const h = await headers();
  const ip = clientIpFromHeaders(h) ?? undefined;

  let result: Awaited<ReturnType<typeof submitManualVerification>>;
  try {
    result = await submitManualVerification({
      userId: session.user.id,
      email: session.user.email!,
      documentFile,
      selfieFile,
      documentBackFile: backFile instanceof File && backFile.size > 0 && kind !== "PASSPORT" ? backFile : null,
      documentType: kind,
      documentScanned: formData.get("documentScanned") === "true",
      turnFiles: formData.getAll("turn").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 4),
      details: {
        country: parsed.data.country,
        number: parsed.data.number,
        expires: parsed.data.noExpiry ? null : parsed.data.expires,
      },
      sendAnyway: formData.get("sendAnyway") === "true",
      consentVersion: "manual-v4",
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
    await tellReviewers(session.user.id);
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
