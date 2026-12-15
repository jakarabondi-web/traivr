import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { QuickReview } from "@/components/admin/identity/quick-review";
import { Button } from "@/components/ui/button";
import { auth } from "@/lib/auth";
import { can } from "@/lib/permissions/can";

export const metadata: Metadata = { title: "Quick review" };

export default async function QuickReviewPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!can(session.user.roles, "trainer.approve")) redirect("/admin/dashboard");

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/admin/identity"><ArrowLeft className="size-4" /> All ID checks</Link>
      </Button>
      <QuickReview />
    </div>
  );
}
