"use client";

import { useActionState } from "react";

import { payInvoiceAction, type ActionState } from "@/server/actions/invoices";
import { Button } from "@/components/ui/button";

const initial: ActionState = { status: "idle" };

export function PayInvoiceButton({ invoiceId, label }: { invoiceId: string; label: string }) {
  const [state, action, pending] = useActionState(payInvoiceAction, initial);
  return (
    <form action={action}>
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <Button type="submit" size="sm" variant="violet" disabled={pending}>{pending ? "Opening…" : label}</Button>
      {state.status === "error" ? <p role="alert" className="mt-1 text-xs text-destructive">{state.message}</p> : null}
    </form>
  );
}
