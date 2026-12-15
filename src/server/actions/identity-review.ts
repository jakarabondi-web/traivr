"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { identityDecisionEmail } from "@/emails/identity";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { sendEmail } from "@/lib/email/client";
import { ISSUING_COUNTRY_CODES } from "@/lib/identity/review/countries";
import { normaliseDocumentNumber } from "@/lib/identity/review/document-hash";
import { assertCan } from "@/lib/permissions/can";
import {
  decideManualIdentity,
  findDocumentMatches,
  IdentityReviewError,
  pendingManualReviews,
  type DocumentMatch,
} from "@/server/services/manual-identity-review";

const country = z.string().refine((c) => ISSUING_COUNTRY_CODES.has(c), "Choose the country that issued the ID.");
const number = z
  .string()
  .max(40)
  .refine((n) => normaliseDocumentNumber(n).length >= 5, "Enter the full ID number.");

async function reviewer() {
  const session = await auth();
  if (!session?.user) throw new Error("Not signed in.");
  assertCan(session.user.roles, "trainer.approve");
  return session.user;
}

export async function checkIdentityDocument(input: {
  userId: string;
  country: string;
  number: string;
}): Promise<{ ok: true; matches: DocumentMatch[] } | { ok: false }> {
  await reviewer();
  const parsed = z.object({ userId: z.string().min(1), country, number }).safeParse(input);
  if (!parsed.success) return { ok: false };
  return { ok: true, matches: await findDocumentMatches(parsed.data) };
}

const tool = z.object({
  face: z.enum(["alike", "unclear", "different", "unavailable"]),
  distance: z.number().min(0).max(5).nullable(),
});

const decision = z.discriminatedUnion("approve", [
  z.object({
    approve: z.literal(true),
    userId: z.string().min(1),
    country,
    documentNumber: number,
    documentExpires: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    noExpiry: z.boolean(),
    checks: z.array(z.literal(true, "Confirm all four checks first.")).length(4),
    tool,
  }),
  z.object({
    approve: z.literal(false),
    userId: z.string().min(1),
    country: z.string().nullable(),
    documentNumber: z.string().max(40).nullable(),
    reason: z.string().trim().min(10, "Tell the trainer what to fix.").max(500),
    tool,
  }),
]);

export type DecisionInput = z.input<typeof decision>;
export type DecisionResult = { ok: true; nextUserId: string | null } | { ok: false; message: string };

export async function decideIdentity(input: DecisionInput): Promise<DecisionResult> {
  const me = await reviewer();
  const parsed = decision.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the details." };
  const d = parsed.data;

  if (d.approve && !d.documentExpires && !d.noExpiry) {
    return { ok: false, message: "Enter the expiry date, or tick that this ID has none." };
  }

  const countryOk = d.country !== null && ISSUING_COUNTRY_CODES.has(d.country);
  const numberOk = d.documentNumber !== null && normaliseDocumentNumber(d.documentNumber).length >= 5;
  const notes = d.approve ? "Name, face, code and document confirmed by reviewer." : d.reason;

  try {
    await decideManualIdentity({
      userId: d.userId,
      reviewerId: me.id,
      approve: d.approve,
      notes,
      country: countryOk ? d.country : null,
      documentNumber: countryOk && numberOk ? d.documentNumber : null,
      documentExpires: d.approve && !d.noExpiry ? d.documentExpires : null,
      tool: d.tool,
    });
  } catch (err) {
    if (err instanceof IdentityReviewError) return { ok: false, message: err.message };
    throw err;
  }

  const user = await prisma.user.findUnique({ where: { id: d.userId }, select: { email: true, firstName: true } });
  if (user) {
    // Already recorded; a mail failure must not look like a failed decision.
    await sendEmail({ to: user.email, ...identityDecisionEmail(user.firstName, d.approve, notes) }).catch((err) =>
      console.error("[identity] decision email failed:", err)
    );
  }

  revalidatePath("/admin/identity");
  revalidatePath("/admin/compliance");
  const next = (await pendingManualReviews()).find((v) => v.userId !== d.userId);
  return { ok: true, nextUserId: next?.userId ?? null };
}
