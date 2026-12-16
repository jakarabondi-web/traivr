"use client";

import { useActionState } from "react";

import { approveCompany, suspendCompany, type ActionState } from "@/server/actions/org-approval";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initial: ActionState = { status: "idle" };

export function CompanyApproval({ organizationId, status, feePercent }: { organizationId: string; status: string; feePercent: number | null }) {
  const [saved, save, saving] = useActionState(approveCompany, initial);
  const [stopped, stop, stopping] = useActionState(suspendCompany, initial);
  const active = status === "ACTIVE";
  const said = saved.message ? saved : stopped;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <form action={save} className="flex items-center gap-2">
          <input type="hidden" name="organizationId" value={organizationId} />
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Your fee
            <Input name="feePercent" inputMode="numeric" defaultValue={feePercent ?? ""} placeholder="e.g. 40" className="w-20" required />%
          </label>
          <Button type="submit" size="sm" variant={active ? "outline" : "violet"} disabled={saving}>{saving ? "Saving…" : active ? "Save fee" : "Approve"}</Button>
        </form>
        {active ? (
          <form action={stop}>
            <input type="hidden" name="organizationId" value={organizationId} />
            <Button type="submit" size="sm" variant="ghost" disabled={stopping}>Suspend</Button>
          </form>
        ) : null}
      </div>
      {said.message ? <p role="status" className={said.status === "error" ? "text-right text-xs text-destructive" : "text-right text-xs text-success"}>{said.message}</p> : null}
    </div>
  );
}
