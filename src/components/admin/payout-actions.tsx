"use client";

import { useActionState, useState } from "react";

import { approvePayout, declinePayout, recordPayout, type ActionState } from "@/server/actions/payouts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const initialState: ActionState = { status: "idle" };

export function PayoutActions({
  canSend,
  sending,
  unsure,
  payoutRequestId,
  amountLabel,
  trainerName,
}: {
  /** The site itself can send this one. */
  canSend: boolean;
  /** Already handed to the provider; no answer yet. */
  sending: boolean;
  /** Sent once with no clear answer, so it can be sent again. */
  unsure: boolean;
  payoutRequestId: string;
  amountLabel: string;
  trainerName: string;
}) {
  const [approveState, approveAction, approving] = useActionState(approvePayout, initialState);
  const [declineState, declineAction, declining] = useActionState(declinePayout, initialState);
  const [recordState, recordAction, recording] = useActionState(recordPayout, initialState);
  const [recordOpen, setRecordOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-2 md:justify-end">
      {approveState.status === "success" && approveState.message ? (
        <span className="text-xs text-success">{approveState.message}</span>
      ) : null}
      {declineState.message ? (
        <span className="text-xs text-muted-foreground">{declineState.message}</span>
      ) : null}

      <Dialog open={recordOpen} onOpenChange={setRecordOpen}>
        <DialogTrigger asChild>
          <Button size="sm" variant={canSend ? "outline" : "violet"}>Record payment</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record {amountLabel} paid to {trainerName}</DialogTitle>
            <DialogDescription>Use this after you have sent the money yourself. The trainer is told it has been paid.</DialogDescription>
          </DialogHeader>
          <form action={recordAction} className="space-y-4">
            <input type="hidden" name="payoutRequestId" value={payoutRequestId} />
            <Input name="reference" aria-label="Reference from the receipt" placeholder="Reference from the receipt" minLength={4} required />
            {recordState.status === "error" ? <p role="alert" className="text-sm text-destructive">{recordState.message}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRecordOpen(false)}>Cancel</Button>
              <Button type="submit" variant="violet" disabled={recording}>{recording ? "Saving…" : "Mark as paid"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {canSend && (!sending || unsure) ? <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogTrigger asChild>
          <Button size="sm" variant="violet">
            {unsure ? "Try again" : "Approve & send"}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send {amountLabel} to {trainerName}?</DialogTitle>
            <DialogDescription>
              This releases funds to the trainer&apos;s chosen payout provider. Payouts cannot be
              reversed from this screen once sent.
            </DialogDescription>
          </DialogHeader>
          {approveState.status === "error" && approveState.message ? (
            <p role="alert" className="text-sm text-destructive">{approveState.message}</p>
          ) : null}
          <form action={approveAction}>
            <input type="hidden" name="payoutRequestId" value={payoutRequestId} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="violet" disabled={approving}>
                {approving ? "Sending…" : "Confirm and send"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog> : null}

      {sending ? null : <Dialog open={declineOpen} onOpenChange={setDeclineOpen}>
        <DialogTrigger asChild>
          <Button size="sm" variant="outline">
            Decline
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline payout request</DialogTitle>
            <DialogDescription>
              The trainer is notified with your reason, and their earnings return to their available
              balance.
            </DialogDescription>
          </DialogHeader>
          <form action={declineAction} className="space-y-4">
            <input type="hidden" name="payoutRequestId" value={payoutRequestId} />
            <Input name="reason" placeholder="Reason shown to the trainer" required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeclineOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={declining}>
                {declining ? "Declining…" : "Decline request"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>}
    </div>
  );
}
