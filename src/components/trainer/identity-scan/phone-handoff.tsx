"use client";

/* eslint-disable @next/next/no-img-element -- generated in the browser */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Smartphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { phoneScanLink } from "@/server/actions/identity-scan";
import { isTouchDevice } from "./camera";

const never = () => () => {};
/** Renewed before the link inside it runs out. */
const RENEW_MS = 12 * 60_000;

/**
 * Computers only: a code that carries the scan on to a phone. The link opens
 * this one ID check without signing in, for 15 minutes or until it is sent.
 */
export function PhoneHandoff({ showCode = false }: { showCode?: boolean }) {
  const router = useRouter();
  const onComputer = useSyncExternalStore(never, () => !isTouchDevice(), () => false);
  const [code, setCode] = useState<string | null>(null);
  const [wanted, setWanted] = useState(showCode);
  const [failed, setFailed] = useState(false);

  const draw = useCallback(async () => {
    try {
      const [path, { toDataURL }] = await Promise.all([phoneScanLink(), import("qrcode")]);
      if (!path) throw new Error("no link");
      setCode(await toDataURL(window.location.origin + path, { width: 560, margin: 1, errorCorrectionLevel: "L" }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!onComputer || !wanted) return;
    const first = setTimeout(() => void draw(), 0);
    const renew = setInterval(() => void draw(), RENEW_MS);
    // Moves this screen on once the phone has sent everything.
    const look = setInterval(() => router.refresh(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(renew);
      clearInterval(look);
    };
  }, [onComputer, wanted, draw, router]);

  // Nothing is drawn until the browser says this isn't a phone.
  if (!onComputer) return null;
  return (
    <div className="rounded-xl border border-primary/40 bg-primary/5 p-4">
      {wanted && !failed ? (
        <div className="flex items-center gap-5">
          {code ? <img src={code} alt="Code that carries this on to your phone" className="size-44 shrink-0 rounded-md bg-white" /> : <span className="size-44 shrink-0 animate-pulse rounded-md bg-muted" />}
          <div className="space-y-1.5 text-sm">
            <p className="text-base font-semibold">Use your phone. It&apos;s quicker.</p>
            <p className="text-muted-foreground">Point your phone&apos;s camera at the code and tap the link. No need to sign in again.</p>
            <p className="text-muted-foreground">This page updates when you&apos;re done. Don&apos;t share the code.</p>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm">{failed ? "The code couldn't be made." : "Easier on your phone?"}</p>
          <Button type="button" variant="outline" onClick={() => { setFailed(false); setWanted(true); }}><Smartphone className="size-4" /> {failed ? "Try again" : "Continue on phone"}</Button>
        </div>
      )}
    </div>
  );
}
