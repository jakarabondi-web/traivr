"use client";

import { useActionState } from "react";

import { suspendTestAccounts, type ActionState } from "@/server/actions/users";
import { Button } from "@/components/ui/button";

const initial: ActionState = { status: "idle" };

export function SuspendTestAccounts({ count }: { count: number }) {
  const [state, action, pending] = useActionState(suspendTestAccounts, initial);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3" onSubmit={(e) => { if (!confirm(`Suspend ${count} test account${count === 1 ? "" : "s"}? They'll be signed out and can't sign in until you set them back to Active.`)) e.preventDefault(); }}>
      <Button type="submit" variant="outline" size="sm" disabled={pending || count === 0}>
        {pending ? "Suspending…" : count === 0 ? "All test accounts are suspended" : `Suspend ${count} active test account${count === 1 ? "" : "s"}`}
      </Button>
      {state.message ? <p role="status" className={state.status === "error" ? "text-xs text-destructive" : "text-xs text-success"}>{state.message}</p> : null}
    </form>
  );
}
