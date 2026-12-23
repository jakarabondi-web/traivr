"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { assertCan } from "@/lib/permissions/can";
import { sendReminderNow } from "@/server/services/reminders";

export type ReminderState = { status: "idle" | "success" | "error"; message?: string };
const MAX_PER_CLICK = 100;

export async function remindTrainers(_prev: ReminderState, formData: FormData): Promise<ReminderState> {
  const session = await auth();
  if (!session?.user) return { status: "error", message: "Sign in again." };
  try {
    assertCan(session.user.roles, "trainer.approve");
  } catch {
    return { status: "error", message: "Only operations managers and super admins can send reminders." };
  }
  const ids = [...new Set(formData.getAll("userId").filter((v): v is string => typeof v === "string" && v.length > 0))].slice(0, MAX_PER_CLICK);
  if (ids.length === 0) return { status: "error", message: "No one to remind." };

  const results = [];
  for (const id of ids) results.push(await sendReminderNow(id, session.user.id));
  revalidatePath("/admin/trainers");

  const sent = results.filter((r) => r.ok).length;
  if (ids.length === 1) {
    return sent ? { status: "success", message: "Reminder sent." } : { status: "error", message: results[0]!.reason };
  }
  const skipped = ids.length - sent;
  return { status: sent ? "success" : "error", message: `${sent} reminder${sent === 1 ? "" : "s"} sent${skipped ? `, ${skipped} skipped (reminded in the last day, or nothing for them to do)` : ""}.` };
}
