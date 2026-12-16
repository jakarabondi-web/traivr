"use client";

import { EnrollFlow } from "@/components/shared/two-factor-settings";
import { SignOutButton } from "@/components/shared/sign-out-button";

/** Staff can see everyone's data, so a password alone isn't enough to get in. */
export function StaffTwoFactorGate() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-5 py-10">
      <div>
        <h1 className="text-2xl font-semibold">Set up two-step sign-in</h1>
        <p className="mt-2 text-muted-foreground">Staff accounts need a code from your phone as well as a password. It takes about a minute, once.</p>
      </div>
      <div className="rounded-xl border border-border bg-card p-6">
        <EnrollFlow onDone={() => window.location.reload()} />
      </div>
      <SignOutButton />
    </main>
  );
}
