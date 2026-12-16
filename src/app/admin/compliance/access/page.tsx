import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { auth } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/permissions/roles";
import { confirmAccessReview } from "@/server/actions/access-review";
import { ACCESS_REVIEW_DAYS, lastAccessReview, staffAccess } from "@/server/services/access-review";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = { title: "Access review" };

export default async function AccessReviewPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const [staff, last] = await Promise.all([staffAccess(), lastAccessReview()]);
  const next = last ? new Date(last.createdAt.getTime() + ACCESS_REVIEW_DAYS * 86_400_000) : null;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild><Link href="/admin/compliance"><ArrowLeft className="size-4" /> Compliance</Link></Button>
      <PageHeader
        title="Access review"
        description={last && next ? `Last checked ${last.createdAt.toLocaleDateString()}. Next one due ${next.toLocaleDateString()}.` : "Not checked yet. Do this every three months."}
      />
      <Card>
        <CardContent className="pt-4 pb-4">
          <ul className="divide-y divide-border">
            {staff.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{s.firstName} {s.lastName}</p>
                  <p className="text-muted-foreground">{s.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.roles.map((r) => r.replace(/_/g, " ").toLowerCase()).join(", ")} · {s.lastLoginAt ? `last signed in ${s.lastLoginAt.toLocaleDateString()}` : "never signed in"}
                  </p>
                </div>
                <div className="flex gap-2">
                  {s.status === "ACTIVE" ? null : <Badge variant="outline">{s.status.toLowerCase()}</Badge>}
                  <Badge variant={s.twoFactorEnabled ? "success" : "warning"}>{s.twoFactorEnabled ? "Two-step on" : "No two-step"}</Badge>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        {isSuperAdmin(session.user.roles) ? <form action={confirmAccessReview}><Button type="submit" variant="violet">Everyone here should have access</Button></form> : null}
        <Button variant="outline" asChild><Link href="/admin/users">Change someone&apos;s access</Link></Button>
      </div>
    </div>
  );
}
