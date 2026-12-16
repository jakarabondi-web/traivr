import Link from "next/link";

import { acceptDataAgreement } from "@/server/actions/organization";
import { Button } from "@/components/ui/button";

export function DataAgreementNotice({ canAccept }: { canAccept: boolean }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-sm">
      <p>
        Your company needs to accept our <Link href="/legal/data-processing" target="_blank" className="font-medium underline">data processing agreement</Link>.
        {canAccept ? "" : " Ask a company admin to do it."}
      </p>
      {canAccept ? <form action={acceptDataAgreement}><Button type="submit" size="sm" variant="violet">Accept for my company</Button></form> : null}
    </div>
  );
}
