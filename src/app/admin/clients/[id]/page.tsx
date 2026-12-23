import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FolderKanban, Users, Receipt } from "lucide-react";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { can } from "@/lib/permissions/can";
import { CompanyApproval } from "@/components/admin/company-approval";
import { PageHeader } from "@/components/shared/page-header";
import { KpiCard } from "@/components/shared/kpi-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge-status";

export const metadata: Metadata = { title: "Client detail" };
const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { id } = await params;

  const org = await prisma.organization.findUnique({
    where: { id },
    include: {
      clientProfile: true,
      members: { include: { user: { select: { firstName: true, lastName: true, email: true } } }, orderBy: { invitedAt: "asc" } },
      projects: { orderBy: { createdAt: "desc" }, include: { _count: { select: { tasks: true } } } },
      invoices: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!org) notFound();

  const canApprove = can(session.user.roles, "client.approve");
  const billed = org.invoices.filter((i) => i.status !== "DRAFT").reduce((s, i) => s + i.amountCents, 0);
  const paid = org.invoices.filter((i) => i.paidAt).reduce((s, i) => s + i.amountCents, 0);
  const p = org.clientProfile;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/admin/clients"><ArrowLeft className="size-4" /> All clients</Link>
      </Button>

      <PageHeader title={org.name} description={org.industry ?? undefined} actions={<StatusBadge status={org.status} />} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Projects" value={String(org.projects.length)} />
        <KpiCard label="Members" value={String(org.members.length)} />
        <KpiCard label="Billed" value={usd(billed)} />
        <KpiCard label="Paid" value={usd(paid)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle className="text-base">Company</CardTitle></CardHeader>
          <CardContent className="space-y-3 pb-6 text-sm">
            <div><span className="text-muted-foreground">Contact: </span>{p?.contactName ?? "—"}{p?.contactTitle ? `, ${p.contactTitle}` : ""}</div>
            <div><span className="text-muted-foreground">Website: </span>{org.website ? <a className="underline" href={org.website} target="_blank" rel="noreferrer">{org.website}</a> : "—"}</div>
            <div><span className="text-muted-foreground">Company size: </span>{p?.companySize ?? "—"}</div>
            <div><span className="text-muted-foreground">Expected volume: </span>{p?.estimatedVolume ?? "—"}</div>
            <div><span className="text-muted-foreground">Fee: </span>{org.feePercent != null ? `${org.feePercent}% on top of trainer pay` : "Not set"}</div>
            <div><span className="text-muted-foreground">Joined: </span>{org.createdAt.toLocaleDateString()}</div>
            {org.useCase ? <div><p className="text-muted-foreground">What they need:</p><p className="mt-1 whitespace-pre-wrap">{org.useCase}</p></div> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Approval</CardTitle></CardHeader>
          <CardContent className="pb-6 text-sm">
            {canApprove ? <CompanyApproval organizationId={org.id} status={org.status} feePercent={org.feePercent} /> : <p className="text-muted-foreground">Only operations managers and super admins can change approval.</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Projects</CardTitle></CardHeader>
        <CardContent className="pb-6">
          {org.projects.length === 0 ? <EmptyState icon={FolderKanban} title="No projects yet" /> : (
            <Table>
              <TableHeader><TableRow><TableHead>Project</TableHead><TableHead>Field</TableHead><TableHead>Tasks</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {org.projects.map((pr) => (
                  <TableRow key={pr.id}>
                    <TableCell className="font-medium">{pr.name}</TableCell>
                    <TableCell className="text-sm">{pr.domain}</TableCell>
                    <TableCell className="tabular-nums">{pr._count.tasks}</TableCell>
                    <TableCell><StatusBadge status={pr.status} /></TableCell>
                    <TableCell className="text-right"><Button size="sm" variant="outline" asChild><Link href={`/admin/projects/${pr.id}`}>View</Link></Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Members</CardTitle></CardHeader>
          <CardContent className="divide-y divide-border pb-4 text-sm">
            {org.members.length === 0 ? <EmptyState icon={Users} title="No members yet" /> : org.members.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{m.user.firstName} {m.user.lastName}</p>
                  <p className="truncate text-muted-foreground"><a className="underline" href={`mailto:${m.user.email}`}>{m.user.email}</a></p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{m.role.toLowerCase()}{m.joinedAt ? "" : " · invited"}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Invoices</CardTitle></CardHeader>
          <CardContent className="divide-y divide-border pb-4 text-sm">
            {org.invoices.length === 0 ? <EmptyState icon={Receipt} title="No invoices yet" /> : org.invoices.map((inv) => (
              <div key={inv.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{inv.number ?? "Draft"}</p>
                  <p className="text-muted-foreground">{inv.createdAt.toLocaleDateString()}{inv.dueDate ? ` · due ${inv.dueDate.toLocaleDateString()}` : ""}</p>
                </div>
                <div className="flex items-center gap-3"><span className="tabular-nums">{usd(inv.amountCents)}</span><StatusBadge status={inv.status} /></div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
