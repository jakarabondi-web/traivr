"use client";

/* eslint-disable @next/next/no-img-element -- generated in the browser */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { isTouchDevice } from "./camera";

const never = () => () => {};

/**
 * Computers only: a code that opens this page on a phone. It carries no
 * sign-in, so a photographed code gives nothing away; they sign in there.
 */
export function PhoneHandoff({ showCode = false, note }: { /** Show the code without being asked, when this computer can't scan. */ showCode?: boolean; note?: string }) {
  const router = useRouter();
  const onComputer = useSyncExternalStore(never, () => !isTouchDevice(), () => false);
  const [code, setCode] = useState<string | null>(null);

  // Moves this screen on once the phone has sent everything.
  useEffect(() => {
    if (!code) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [code, router]);

  const open = useCallback(async () => {
    const { toDataURL } = await import("qrcode");
    setCode(await toDataURL(`${window.location.origin}/trainer/verification`, { width: 400, margin: 1 }));
  }, []);

  useEffect(() => {
    if (!showCode) return;
    const soon = setTimeout(() => void open(), 0);
    return () => clearTimeout(soon);
  }, [showCode, open]);

  // Nothing is drawn until the browser says this isn't a phone.
  if (!onComputer) return null;

  return (
    <div className="rounded-lg border border-border p-4">
      {code ? (
        <div className="flex items-center gap-4">
          <img src={code} alt="Code that opens this page on your phone" className="size-36 rounded-md bg-white" />
          <div className="space-y-1 text-sm">
            <p className="font-medium">Point your phone&apos;s camera at this</p>
            {note ? <p className="text-muted-foreground">{note}</p> : null}
            <p className="text-muted-foreground">Sign in with the same account and finish there. This page updates when you&apos;re done.</p>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm"><span className="font-medium">Easier on your phone?</span> <span className="text-muted-foreground">Phone cameras scan better.</span></p>
          <Button type="button" variant="outline" onClick={() => void open()}><Smartphone className="size-4" /> Continue on phone</Button>
        </div>
      )}
    </div>
  );
}
