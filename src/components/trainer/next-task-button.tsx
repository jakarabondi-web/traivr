"use client";

import { useActionState } from "react";
import { ArrowRight } from "lucide-react";

import { getNextTask, type ActionState } from "@/server/actions/tasks";
import { Button } from "@/components/ui/button";

const initial: ActionState = { status: "idle" };

export function NextTaskButton({ projectId, label = "Get next task" }: { projectId: string; label?: string }) {
  const [state, action, pending] = useActionState(getNextTask, initial);
  return (
    <form action={action} className="inline-flex max-w-full flex-wrap items-center justify-end gap-2 whitespace-normal">
      <input type="hidden" name="projectId" value={projectId} />
      {state.message ? <p role="status" className={state.status === "error" ? "max-w-60 text-left text-sm text-destructive" : "max-w-60 text-left text-sm text-muted-foreground"}>{state.message}</p> : null}
      <Button type="submit" variant="violet" disabled={pending}>{pending ? "Finding one…" : label} <ArrowRight className="size-4" /></Button>
    </form>
  );
}
