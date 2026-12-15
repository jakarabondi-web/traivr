"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { identityDecisionEmail } from "@/emails/identity";
import { assertCan } from "@/lib/permissions/can";
import { VerificationError, reviewVerification } from "@/server/services/identity-verification";

export type ActionState = { status: "idle" | "success" | "error"; message?: string };

const schema = z.object({
  userId: z.string().min(1),
  approve: z.enum(["true", "false"]),
  notes: z.string().trim().min(10, "Explain the decision — this is shown to the trainer if rejected."),
});

export async function reviewVerificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Not signed in." };
  assertCan(session.user.roles, "trainer.approve");

  const parsed = schema.safeParse({
    userId: formData.get("userId"),
    approve: formData.get("approve"),
    notes: formData.get("notes"),
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check your notes." };

  // Photo submissions go through the review desk, which enforces its checks.
  const record = await prisma.identityVerification.findUnique({
    where: { userId: parsed.data.userId },
    select: { provider: true },
  });
  if (record?.provider === "manual") return { status: "error", message: "Open ID checks to review this one." };

  try {
    await reviewVerification({
      userId: parsed.data.userId,
      reviewerId: session.user.id,
      approve: parsed.data.approve === "true",
      notes: parsed.data.notes,
    });
  } catch (err) {
    if (err instanceof VerificationError) return { status: "error", message: err.message };
    throw err;
  }

  const user = await prisma.user.findUnique({
    where: { id: parsed.data.userId },
    select: { email: true, firstName: true },
  });
  if (user) {
    // The decision is already recorded; a mail failure must not undo it.
    await sendEmail({
      to: user.email,
      ...identityDecisionEmail(user.firstName, parsed.data.approve === "true", parsed.data.notes),
    }).catch((err) => console.error("[identity] decision email failed:", err));
  }

  revalidatePath("/admin/compliance");
  return { status: "success", message: "Decision recorded." };
}
