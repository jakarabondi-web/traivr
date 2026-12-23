import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2 } from "lucide-react";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { can } from "@/lib/permissions/can";
import { markLeadHandled } from "@/server/actions/org-approval";
import { CompanyApproval } from "@/components/admin/company-approval";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge-status";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const canApprove = can(session.user.roles, "client.approve");
  const leads = await prisma.salesLead.findMany({ where: { handledAt: null }, orderBy: { createdAt: "desc" }, take: 50 });
  const orgs = await prisma.organization.findMany({
    include: { clientProfile: true, _count: { select: { projects: true, members: true } } },
    orderBy: { createdAt: "desc" },
  });
  const waiting = orgs.filter((o) => o.status === "TRIAL" || o.status === "PENDING_APPROVAL");

  return (
    <div className="space-y-6">
      <PageHeader title="Client organizations" description={waiting.length ? `${waiting.length} waiting for your approval. Their projects open once you set a fee and approve.` : `${orgs.length} organizations on the platform.`} />
      {leads.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Companies that asked to talk ({leads.length})</CardTitle></CardHeader>
          <CardContent className="divide-y divide-border pb-4">
            {leads.map((l) => (
              <div key={l.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{l.company}</p>
                  <p className="text-muted-foreground">{l.name} · <a className="underline" href={`mailto:${l.workEmail}`}>{l.workEmail}</a> · {l.createdAt.toLocaleDateString()}</p>
                  <p className="mt-1 whitespace-pre-wrap">{l.useCase}</p>
                </div>
                {canApprove ? <form action={markLeadHandled}><input type="hidden" name="leadId" value={l.id} /><Button type="submit" size="sm" variant="outline">Done</Button></form> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
      {waiting.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Waiting for approval</CardTitle></CardHeader>
          <CardContent className="divide-y divide-border pb-4">
            {waiting.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center justify-between gap-4 py-4 text-sm">
                <div className="min-w-0 flex-1 basis-72">
                  <Link href={`/admin/clients/${o.id}`} className="font-medium hover:underline">{o.name}</Link>
                  <p className="text-muted-foreground">{o.clientProfile?.contactName ?? "No contact name"}{o.website ? <> · <a className="underline" href={o.website} target="_blank" rel="noreferrer">website</a></> : null} · {o._count.projects} project{o._count.projects === 1 ? "" : "s"}</p>
                  {o.useCase ? <p className="mt-1 whitespace-pre-wrap">{o.useCase}</p> : null}
                </div>
                {canApprove ? <CompanyApproval organizationId={o.id} status={o.status} feePercent={o.feePercent} /> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardContent className="pt-6 pb-6">
          {orgs.length === 0 ? <EmptyState icon={Building2} title="No client organizations yet" /> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Organization</TableHead><TableHead>Industry</TableHead><TableHead>Projects</TableHead>
                <TableHead>Members</TableHead><TableHead>Status</TableHead><TableHead>Joined</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {orgs.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link href={`/admin/clients/${o.id}`} className="font-medium hover:underline">{o.name}</Link>
                      <p className="text-xs text-muted-foreground">{o.clientProfile?.contactName ?? "—"}{o.website ? <> · <a className="underline" href={o.website} target="_blank" rel="noreferrer">website</a></> : null}</p>
                      {canApprove && !waiting.includes(o) ? <div className="mt-2 w-fit"><CompanyApproval organizationId={o.id} status={o.status} feePercent={o.feePercent} /></div> : null}
                    </TableCell>
                    <TableCell className="text-sm">{o.industry ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">{o._count.projects}</TableCell>
                    <TableCell className="tabular-nums">{o._count.members}</TableCell>
                    <TableCell><StatusBadge status={o.status} /></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{o.createdAt.toLocaleDateString()}</TableCell>
                    <TableCell className="text-right"><Button size="sm" variant="outline" asChild><Link href={`/admin/clients/${o.id}`}>View</Link></Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
