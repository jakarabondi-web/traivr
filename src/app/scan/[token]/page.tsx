import type { Metadata } from "next";
import { CheckCircle2 } from "lucide-react";

import { LiveScan } from "@/components/trainer/identity-scan/live-scan";
import { LogoLockup } from "@/components/shared/logo-lockup";
import { prisma } from "@/lib/db/prisma";
import { openHandoff } from "@/lib/identity/handoff";
import { livenessTurns } from "@/lib/identity/review/liveness";
import { selfieCode } from "@/lib/identity/selfie-code";
import { credentialExpiryStatus } from "@/lib/utils/credential-expiry";
import { scannerFor } from "@/server/services/identity-scan-access";

// Photo checks run in the submit action and just after it.
export const maxDuration = 60;

export const metadata: Metadata = { title: "Verify your ID", robots: { index: false }, referrer: "no-referrer" };

/** Where a computer's code leads: the ID check on a phone, for that one account, without signing in. */
export default async function PhoneScanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const who = await scannerFor(token);
  const record = who ? await prisma.identityVerification.findUnique({ where: { userId: who.id } }) : null;
  const expired = record?.status === "VERIFIED" && credentialExpiryStatus(record.expiresAt) === "expired";
  const open = who && record?.status !== "PENDING" && (record?.status !== "VERIFIED" || expired);
  const attempts = expired ? 0 : (record?.attempts ?? 0);
  // The link stops working the moment photos are sent, which is also when this page next loads.
  const holder = who ? null : openHandoff(token);
  const sent = holder ? (await prisma.identityVerification.findUnique({ where: { userId: holder.userId }, select: { status: true } }))?.status === "PENDING" : record?.status === "PENDING";

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-4 py-6">
      <LogoLockup className="h-12 w-auto self-start" />
      {open ? (
        <>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Hi {who.firstName}, let&apos;s verify your ID</h1>
            <p className="mt-1 text-sm text-muted-foreground">It takes about a minute. Have your ID ready.</p>
          </div>
          <LiveScan handoff={token} code={selfieCode(who.id, attempts)} turns={livenessTurns(who.id, attempts)} />
        </>
      ) : sent ? (
        <div role="status" className="space-y-2 py-16 text-center">
          <CheckCircle2 className="mx-auto size-12 text-success" />
          <h1 className="text-2xl font-semibold">All done</h1>
          <p className="text-muted-foreground">Our team will confirm it and email you. You can close this page. Your computer will update by itself.</p>
        </div>
      ) : (
        <div className="space-y-2 py-16 text-center">
          <h1 className="text-2xl font-semibold">This link has ended</h1>
          <p className="text-muted-foreground">Refresh the page on your computer and scan the new code.</p>
        </div>
      )}
    </main>
  );
}
