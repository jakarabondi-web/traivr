"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/permissions/roles";
import { recordAccessReview } from "@/server/services/access-review";

export async function confirmAccessReview(): Promise<void> {
  const session = await auth();
  if (!session?.user || !isSuperAdmin(session.user.roles)) throw new Error("Only a super admin can confirm an access review.");
  await recordAccessReview(session.user.id);
  revalidatePath("/admin/compliance/access");
}
