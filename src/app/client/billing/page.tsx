import type { Metadata } from "next";
import Link from "next/link";
import { DollarSign, Receipt, TrendingUp } from "lucide-react";

import { prisma } from "@/lib/db/prisma";
import { paypalReady } from "@/lib/payments/paypal-api";
import { stripeReady } from "@/lib/payments/stripe-api";
import { requireTenant } from "@/server/services/tenant";
import { PageHeader } from "@/components/shared/page-header";
import { KpiCard } from "@/components/shared/kpi-card";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Billing" };
const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export default async function BillingPage() {
  const tenant = await requireTenant();
  const how = paypalReady() ? "Pay each invoice online by PayPal or card." : stripeReady() ? "Pay each invoice online by card." : "Each invoice is emailed to your company admins.";

  const [totals, thisMonth, projects] = await Promise.all([
    prisma.invoice.aggregate({
      where: { organizationId: tenant.organizationId, status: "PAID" },
      _sum: { amountCents: true },
    }),
    prisma.invoice.aggregate({
      where: {
        organizationId: tenant.organizationId,
        status: { in: ["SENT", "OVERDUE", "PAID"] },
        createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
      },
      _sum: { amountCents: true },
    }),
    prisma.project.aggregate({
      where: { organizationId: tenant.organizationId, status: "ACTIVE" },
      _sum: { budgetCents: true },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Billing" description="What you've spent and how you pay." />

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Paid to date" value={usd(totals._sum.amountCents ?? 0)} icon={DollarSign} />
        <KpiCard label="This month" value={usd(thisMonth._sum.amountCents ?? 0)} icon={TrendingUp} />
        <KpiCard label="Committed budget" value={usd(projects._sum.budgetCents ?? 0)} icon={Receipt} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">How you pay</CardTitle>
          <CardDescription>
            We invoice you for the answers you accepted, due in 30 days. {how}
          </CardDescription>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Invoices</CardTitle></CardHeader>
        <CardContent className="pb-6">
          <Button variant="outline" asChild><Link href="/client/invoices">View all invoices</Link></Button>
        </CardContent>
      </Card>
    </div>
  );
}
