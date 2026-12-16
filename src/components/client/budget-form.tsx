"use client";

import { useActionState } from "react";

import { setProjectBudget, type ActionState } from "@/server/actions/client-projects";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initial: ActionState = { status: "idle" };

export function BudgetForm({ projectId, budgetCents }: { projectId: string; budgetCents: number | null }) {
  const [state, action, pending] = useActionState(setProjectBudget, initial);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="projectId" value={projectId} />
      <div className="w-36">
        <label htmlFor="budget" className="text-xs text-muted-foreground">Budget (USD)</label>
        <Input id="budget" name="dollars" type="number" min={1} step="0.01" required defaultValue={budgetCents === null ? "" : (budgetCents / 100).toFixed(2)} />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      {state.message ? <p role="status" className={state.status === "error" ? "w-full text-xs text-destructive" : "w-full text-xs text-success"}>{state.message}</p> : null}
    </form>
  );
}
