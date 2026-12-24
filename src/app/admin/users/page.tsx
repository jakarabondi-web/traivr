import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck, Users } from "lucide-react";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { isSuperAdmin, type GlobalRole } from "@/lib/permissions/roles";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge-status";
import { EmptyState } from "@/components/shared/empty-state";
import { SuspendTestAccounts } from "@/components/admin/suspend-test-accounts";
import { TEST_ACCOUNT_WHERE } from "@/lib/utils/test-account";
import { UserRoleManager } from "@/components/admin/user-role-manager";

export const metadata: Metadata = { title: "Users & roles" };

export default async function AdminUsersPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const canManage = isSuperAdmin(session.user.roles);

  const users = await prisma.user.findMany({
    include: { roles: { include: { role: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const testAccounts = await prisma.user.findMany({
    where: { ...TEST_ACCOUNT_WHERE, deletedAt: null },
    select: { id: true, email: true, firstName: true, lastName: true, status: true, roles: { select: { role: { select: { key: true } } } } },
    orderBy: { email: "asc" },
  });
  const activeTests = testAccounts.filter((t) => (t.status === "ACTIVE" || t.status === "PENDING") && t.id !== session.user.id);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Users & roles"
        description="Grant and revoke platform access. Every change is written to the audit log."
      />

      {!canManage ? (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-4 text-sm">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            You have read-only access. Only a Super Admin can change roles or account status.
          </p>
        </div>
      ) : null}

      {testAccounts.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Test accounts ({testAccounts.length})</CardTitle></CardHeader>
          <CardContent className="space-y-3 pb-6 text-sm">
            <p className="text-muted-foreground">
              Accounts with a .demo or @example address. They were made for testing and shouldn&apos;t be able to sign in on the
              live site, least of all the ones with staff roles. Suspending signs them out and blocks sign-in. Nothing is deleted,
              and you can set any of them back to Active below.
            </p>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {testAccounts.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate">{t.firstName} {t.lastName} <span className="text-muted-foreground">· {t.email}</span></span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {t.roles.map((r) => r.role.key.replace(/_/g, " ").toLowerCase()).join(", ")}
                    <StatusBadge status={t.status} />
                  </span>
                </li>
              ))}
            </ul>
            {canManage ? <SuspendTestAccounts count={activeTests.length} /> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">All users ({users.length})</CardTitle>
        </CardHeader>
        <CardContent className="pb-6">
          {users.length === 0 ? (
            <EmptyState icon={Users} title="No users yet" />
          ) : (
            <>
            {/* The roles column carries every control on this page — granting,
                revoking, suspending. In the table's horizontal scroller all of
                it sat off-screen on a phone. */}
            <ul className="space-y-3 md:hidden">
              {users.map((u) => (
                <li key={u.id} className="rounded-lg border border-border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{u.firstName} {u.lastName}</p>
                      <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                    </div>
                    <StatusBadge status={u.status} />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Joined {u.createdAt.toLocaleDateString()}
                  </p>
                  <div className="mt-3 border-t border-border pt-3">
                    <UserRoleManager
                      userId={u.id}
                      roles={u.roles.map((r) => r.role.key as GlobalRole)}
                      status={u.status}
                      canManage={canManage}
                    />
                  </div>
                </li>
              ))}
            </ul>

            <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead>Roles & access</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <p className="font-medium">
                        {u.firstName} {u.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={u.status} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {u.createdAt.toLocaleDateString()}
                    </TableCell>
                    <TableCell className="min-w-[320px]">
                      <UserRoleManager
                        userId={u.id}
                        roles={u.roles.map((r) => r.role.key as GlobalRole)}
                        status={u.status}
                        canManage={canManage}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
