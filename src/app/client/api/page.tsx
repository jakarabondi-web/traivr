import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";

import { EXAMPLES } from "@/lib/api/examples";
import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/db/prisma";
import { requireTenant } from "@/server/services/tenant";
import { CodeBlock } from "@/components/shared/code-block";
import { PageHeader } from "@/components/shared/page-header";
import { ApiKeyManager } from "@/components/client/api-key-manager";
import { WebhookManager } from "@/components/client/webhook-manager";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export const metadata: Metadata = { title: "Connect your systems" };

export default async function ClientApiPage() {
  const tenant = await requireTenant();
  const organizationId = tenant.organizationId;

  const [org, keys, webhooks, project, tasks, deliveries] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { status: true } }),
    prisma.apiKey.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } }),
    prisma.webhook.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } }),
    prisma.project.findFirst({ where: { organizationId }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, status: true } }),
    prisma.task.groupBy({ by: ["status"], where: { project: { organizationId } }, _count: true }),
    prisma.webhookDelivery.findMany({ where: { webhook: { organizationId } }, orderBy: { createdAt: "desc" }, take: 10, include: { webhook: { select: { url: true } } } }),
  ]);

  const ex = EXAMPLES(appUrl(), project?.id);
  const sent = tasks.reduce((n, t) => n + t._count, 0);
  const accepted = tasks.find((t) => t.status === "APPROVED")?._count ?? 0;
  const liveKeys = keys.filter((k) => !k.revokedAt && (!k.expiresAt || k.expiresAt > new Date()));
  const steps: { done: boolean; title: string; note: string; code?: string; label?: string }[] = [
    { done: liveKeys.length > 0, title: "Make a key", note: liveKeys.some((k) => k.lastUsedAt) ? "Your key works. We've received calls from it." : "Use a test key first: it checks everything and saves nothing. Then switch to a live key.", code: 'export TRAIVR_KEY="paste your key here"', label: "Set your key" },
    { done: project !== null, title: "Create a project", note: project ? `Using “${project.name}” in the examples below.` : "In the project wizard, or with this call.", code: project ? undefined : ex.create, label: "Create a project" },
    { done: sent > 0, title: "Send tasks", note: sent > 0 ? `${sent.toLocaleString()} received.` : "Up to 5,000 in one call. Sending the same external_ref twice won't make a copy.", code: ex.send, label: "Send tasks" },
    { done: org.status === "ACTIVE" && project?.status === "ACTIVE", title: "Open it to trainers", note: org.status === "ACTIVE" ? (project?.status === "ACTIVE" ? "Open now." : "One call, or press Activate on the project.") : "We check each new company once. You can do this now, and it opens as soon as you're approved.", code: project && project.status !== "ACTIVE" ? ex.open : undefined, label: "Open the project" },
    { done: accepted > 0, title: "Collect the answers", note: accepted > 0 ? `${accepted.toLocaleString()} ready to collect.` : "Ask for them when you like, or add an alert below and we'll tell you.", code: ex.collect, label: "Get accepted answers" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connect your systems"
        description="Send work and collect answers from your own code."
        actions={<Button variant="outline" asChild><Link href="/docs/api" target="_blank">Full API guide</Link></Button>}
      />

      <Card>
        <CardContent className="pt-6 pb-6">
          <ol className="space-y-7">
            {steps.map((step, i) => (
              <li key={step.title} className="flex gap-4">
                <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${step.done ? "bg-success/15 text-success" : "bg-muted text-foreground"}`}>
                  {step.done ? <Check className="size-4" aria-label="Done" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-3">
                  <div>
                    <h2 className="font-semibold">{step.title}</h2>
                    <p className="text-sm text-muted-foreground">{step.note}</p>
                  </div>
                  {step.code ? <CodeBlock code={step.code} label={step.label} /> : null}
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card id="keys">
        <CardHeader>
          <CardTitle className="text-base">Keys</CardTitle>
          <CardDescription>A key only ever reaches {tenant.organizationName}&apos;s data.</CardDescription>
        </CardHeader>
        <CardContent className="pb-6">
          <ApiKeyManager
            canManage={tenant.isOrgAdmin}
            keys={keys.map((k) => ({
              id: k.id,
              name: k.name,
              prefix: k.prefix,
              scopes: k.scopes,
              createdAt: k.createdAt.toISOString(),
              lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
              expiresAt: k.expiresAt?.toISOString() ?? null,
              revokedAt: k.revokedAt?.toISOString() ?? null,
            }))}
          />
        </CardContent>
      </Card>

      <Card id="alerts">
        <CardHeader>
          <CardTitle className="text-base">Alerts to your server</CardTitle>
          <CardDescription>We call your address when something happens. If it doesn&apos;t answer, we keep trying for about three days.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 pb-6">
          <WebhookManager
            canManage={tenant.isOrgAdmin}
            webhooks={webhooks.map((w) => ({ id: w.id, url: w.url, events: w.events, isActive: w.isActive }))}
          />
          {deliveries.length > 0 ? (
            <div>
              <h3 className="text-sm font-medium">Last alerts</h3>
              <ul className="mt-2 divide-y divide-border text-sm">
                {deliveries.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="font-mono text-xs">{d.event}</span>
                    <span className="text-xs text-muted-foreground">
                      {d.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                      {d.success ? "delivered" : `${d.statusCode ? `your server answered ${d.statusCode}` : "no answer"}, ${d.nextAttemptAt ? "trying again" : "gave up"}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
