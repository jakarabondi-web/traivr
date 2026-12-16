import type { Metadata } from "next";
import { Receipt } from "lucide-react";

import { prisma } from "@/lib/db/prisma";
import { requireTenant } from "@/server/services/tenant";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent } from "@/components/ui/card";
import { PayInvoiceButton } from "@/components/client/pay-invoice-button";
import { stripeReady } from "@/lib/payments/stripe-api";
import { StatusBadge } from "@/components/ui/badge-status";

export const metadata: Metadata = { title: "Invoices" };
const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export default async function ClientInvoicesPage() {
  const tenant = await requireTenant();
  const invoices = await prisma.invoice.findMany({
    where: { organizationId: tenant.organizationId, status: { not: "DRAFT" } },
    include: { lineItems: true },
    orderBy: { createdAt: "desc" },
  });

  const online = stripeReady();

  return (
    <div className="space-y-6">
      <PageHeader title="Invoices" description="Billing history for your organization." />
      <Card>
        <CardContent className="pt-6 pb-6">
          {invoices.length === 0 ? (
            <EmptyState icon={Receipt} title="No invoices yet" description="We bill you for the answers you accepted." />
          ) : (
            <ul className="divide-y divide-border">
              {invoices.map((i) => (
                <li key={i.id} className="space-y-3 py-5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">Invoice {i.number}</p>
                      <p className="text-xs text-muted-foreground">
                        {i.createdAt.toLocaleDateString()}{i.dueDate ? ` · due ${i.dueDate.toLocaleDateString()}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={i.status} />
                      <span className="text-lg font-semibold tabular-nums">{usd(i.amountCents)}</span>
                      {online && (i.status === "SENT" || i.status === "OVERDUE") ? <PayInvoiceButton invoiceId={i.id} /> : null}
                    </div>
                  </div>
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {i.lineItems.map((l) => (
                      <li key={l.id} className="flex justify-between gap-3">
                        <span>{l.description}, {l.quantity} × {usd(l.unitCents)}</span>
                        <span className="tabular-nums">{usd(l.amountCents)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
