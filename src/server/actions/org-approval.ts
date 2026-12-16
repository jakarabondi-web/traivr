"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { assertCan } from "@/lib/permissions/can";
import { approveOrganization, OrgApprovalError, suspendOrganization } from "@/server/services/org-approval";

export type ActionState = { status: "idle" | "success" | "error"; message?: string };

const schema = z.object({ organizationId: z.string().min(1), feePercent: z.coerce.number().int("Use a whole number.").min(0).max(500) });

async function staff() {
  const session = await auth();
  if (!session?.user) return null;
  assertCan(session.user.roles, "client.approve");
  return session.user.id;
}

export async function approveCompany(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const actorId = await staff();
  if (!actorId) return { status: "error", message: "Not signed in." };
  const fee = String(formData.get("feePercent") ?? "").trim();
  const parsed = schema.safeParse({ organizationId: formData.get("organizationId"), feePercent: fee === "" ? NaN : fee });
  if (!parsed.success) return { status: "error", message: "Enter your fee as a whole percent, from 0 to 500." };
  try {
    const { projectsOpened } = await approveOrganization({ ...parsed.data, actorId });
    revalidatePath("/admin/clients");
    return { status: "success", message: projectsOpened ? `Saved. ${projectsOpened} project${projectsOpened === 1 ? "" : "s"} opened.` : "Saved." };
  } catch (err) {
    if (err instanceof OrgApprovalError) return { status: "error", message: err.message };
    throw err;
  }
}

export async function suspendCompany(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const actorId = await staff();
  if (!actorId) return { status: "error", message: "Not signed in." };
  await suspendOrganization({ organizationId: String(formData.get("organizationId") ?? ""), actorId });
  revalidatePath("/admin/clients");
  return { status: "success", message: "Suspended. Its projects are paused." };
}

export async function markLeadHandled(formData: FormData): Promise<void> {
  if (!(await staff())) return;
  await prisma.salesLead.updateMany({ where: { id: String(formData.get("leadId") ?? ""), handledAt: null }, data: { handledAt: new Date() } });
  revalidatePath("/admin/clients");
}
