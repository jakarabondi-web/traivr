import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { getTenant } from "@/server/services/tenant";
import { hasAcceptedDpa } from "@/server/services/data-agreement";
import { DataAgreementNotice } from "@/components/client/data-agreement-notice";
import { ClientShell } from "@/components/client/client-shell";
import { OrganizationSetupForm } from "@/components/client/organization-setup-form";
import { LogoLockup } from "@/components/shared/logo-lockup";
import { SignOutButton } from "@/components/shared/sign-out-button";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const tenant = await getTenant();

  // No company yet. The form is shown here, not linked to: every client page,
  // /client/onboarding included, sits inside this layout, so a link would
  // only lead back to this same screen.
  if (!tenant) {
    return (
      <main className="min-h-screen bg-surface px-4 py-10">
        <div className="mx-auto max-w-xl space-y-6">
          <div className="flex items-center justify-between gap-4">
            <LogoLockup className="h-12 w-auto" />
            <SignOutButton />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold">Set up your company</h1>
            <p className="text-sm text-muted-foreground">One form, about two minutes. Your projects, data and team live here, kept apart from every other company.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-6"><OrganizationSetupForm /></div>
        </div>
      </main>
    );
  }

  const [activeProjects, readyExports, accepted] = await Promise.all([
    prisma.project.count({ where: { organizationId: tenant.organizationId, status: "ACTIVE" } }),
    prisma.export.count({
      where: { status: "READY", dataset: { organizationId: tenant.organizationId } },
    }),
    hasAcceptedDpa(tenant.organizationId),
  ]);

  return (
    <ClientShell
      userName={session?.user?.name ?? "Client"}
      userEmail={session?.user?.email ?? ""}
      orgName={tenant.organizationName}
      activeProjects={activeProjects}
      readyExports={readyExports}
    >
      {accepted ? null : <DataAgreementNotice canAccept={tenant.isOrgAdmin} />}
      {children}
    </ClientShell>
  );
}
