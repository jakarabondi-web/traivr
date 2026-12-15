"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { runWaitingCheck } from "@/server/actions/identity-review";

/** Shows checks still running, finishes any that stalled, and refreshes the queue. */
export function WaitingChecks({ count }: { count: number }) {
  const router = useRouter();

  useEffect(() => {
    let live = true;
    void (async () => {
      for (let i = 0; live && i < 200; i++) {
        const { left } = await runWaitingCheck().catch(() => ({ left: 0 }));
        if (!live) return;
        router.refresh();
        if (left === 0) await new Promise((r) => setTimeout(r, 8000));
      }
    })();
    return () => {
      live = false;
    };
  }, [router]);

  return (
    <p role="status" className="flex items-center gap-2 rounded-lg border border-border bg-surface p-4 text-sm">
      <Loader2 className="size-4 animate-spin text-muted-foreground" />
      {count === 1 ? "1 new submission is" : `${count} new submissions are`} being checked. They&apos;ll appear below.
    </p>
  );
}
