"use client";

import { useActionState } from "react";
import { BellRing } from "lucide-react";

import { remindTrainers, type ReminderState } from "@/server/actions/trainer-reminders";
import { Button } from "@/components/ui/button";

const initial: ReminderState = { status: "idle" };

/** One button that emails a reminder to each listed trainer about the step they're on. */
export function RemindTrainers({ userIds, label, variant = "outline", disabledReason }: { userIds: string[]; label: string; variant?: "outline" | "violet" | "ghost"; disabledReason?: string }) {
  const [state, send, sending] = useActionState(remindTrainers, initial);
  return (
    <form
      action={send}
      className="relative z-10 inline-flex flex-col items-end gap-1"
      onSubmit={(e) => { if (userIds.length > 1 && !confirm(`Email a reminder to ${userIds.length} trainers?`)) e.preventDefault(); }}
    >
      {userIds.map((id) => <input key={id} type="hidden" name="userId" value={id} />)}
      <Button type="submit" size="sm" variant={variant} disabled={sending || userIds.length === 0 || Boolean(disabledReason)} title={disabledReason}>
        <BellRing className="size-3.5" /> {sending ? "Sending…" : label}
      </Button>
      {state.message ? <p role="status" className={state.status === "error" ? "max-w-56 text-right text-xs text-destructive" : "max-w-56 text-right text-xs text-success"}>{state.message}</p> : null}
    </form>
  );
}
