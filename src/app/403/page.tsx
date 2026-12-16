import Link from "next/link";
import { ShieldAlert } from "lucide-react";

import { auth, signOut } from "@/lib/auth";
import { Button } from "@/components/ui/button";

async function switchAccount() {
  "use server";
  await signOut({ redirectTo: "/login" });
}

export default async function ForbiddenPage() {
  const email = (await auth())?.user?.email;
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <ShieldAlert className="size-10 text-destructive" />
      <h1 className="text-2xl font-semibold">You don&apos;t have access to this page</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        {email ? <>You&apos;re signed in as <strong className="font-medium text-foreground">{email}</strong>, which can&apos;t open this page. </> : null}
        Trainer, company and admin pages each need their own kind of account.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {email ? (
          <form action={switchAccount}>
            <Button type="submit">Sign in with a different account</Button>
          </form>
        ) : (
          <Button asChild><Link href="/login">Sign in</Link></Button>
        )}
        <Button asChild variant="outline"><Link href="/">Back to home</Link></Button>
      </div>
    </div>
  );
}
