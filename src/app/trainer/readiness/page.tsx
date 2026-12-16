import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Sparkles } from "lucide-react";

import { auth } from "@/lib/auth";
import { getTrainerGate } from "@/server/services/trainer-gate";
import { listReadinessTasksForUser } from "@/server/services/readiness";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { GateBanner } from "@/components/trainer/gate-banner";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Readiness program" };

export default async function ReadinessPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const gate = await getTrainerGate(session.user.id);

  // Reachable once the application is approved, to work through it, and at
  // every step after that: finishing the last question moves the gate on to
  // identity, and this page must still show the result and the way forward.
  const reachable = ["readiness_required", "identity_required", "identity_processing", "approved"].includes(gate.stage);
  if (!reachable) {
    return (
      <div className="space-y-6">
        <PageHeader title="Readiness program" />
        <EmptyState
          icon={Sparkles}
          title="Not available yet"
          description="This unlocks once your application is approved. Your dashboard shows your next step."
          action={<Button variant="violet" asChild><Link href="/trainer/dashboard">Go to dashboard</Link></Button>}
        />
      </div>
    );
  }

  const tasks = await listReadinessTasksForUser(session.user.id);
  const completed = tasks.filter((t) => t.completed).length;
  const bySkill = new Map<string, typeof tasks>();
  for (const t of tasks) bySkill.set(t.skill, [...(bySkill.get(t.skill) ?? []), t]);

  const firstIncomplete = tasks.find((t) => !t.completed);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Readiness program"
        description="Pick the better of two AI answers, then see which one was right and why. Wrong answers don't stop you."
      />

      {tasks.length === 0 ? (
        <EmptyState icon={Sparkles} title="No readiness content yet" description="Check back shortly." />
      ) : (
        <>
          <div className="rounded-xl border border-border bg-surface p-4 text-sm">
            <span className="font-medium">{completed}</span> / {tasks.length} questions answered
            {completed >= tasks.length ? (
              <span className="ml-2 inline-flex items-center gap-1 text-success">
                <CheckCircle2 className="size-4" /> All done
              </span>
            ) : null}
          </div>

          {!firstIncomplete ? <GateBanner gate={gate} /> : null}

          {firstIncomplete ? (
            <Button variant="violet" asChild>
              <Link href={`/trainer/readiness/${firstIncomplete.id}`}>{completed === 0 ? `Start question 1 of ${tasks.length}` : `Continue to question ${completed + 1} of ${tasks.length}`}</Link>
            </Button>
          ) : null}

          {[...bySkill.entries()].map(([skill, skillTasks]) => (
            <div key={skill} className="space-y-3">
              <h2 className="text-sm font-semibold">{skill}</h2>
              <div className="grid gap-3 md:grid-cols-3">
                {skillTasks.map((t) => (
                  <Card key={t.id}>
                    <CardContent className="space-y-2 pt-5 pb-5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">{t.title}</p>
                        {t.completed ? (
                          <Badge variant={t.result?.correct ? "success" : "outline"}>
                            {t.result?.correct ? "Correct" : "Reviewed"}
                          </Badge>
                        ) : null}
                      </div>
                      <Button variant={t.completed ? "outline" : "violet"} size="sm" asChild>
                        <Link href={`/trainer/readiness/${t.id}`}>{t.completed ? "Review" : "Start"}</Link>
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
