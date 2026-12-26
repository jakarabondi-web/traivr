import Link from "next/link";
import { Activity, ArrowDownRight, ArrowUpRight, Globe2, MapPin, ShieldAlert } from "lucide-react";

import { countryName } from "@/lib/security/location";
import type { Row } from "@/lib/analytics/visits";
import { loadLocationWatch, loadVisitReport, RANGES, REPORT_TIME_ZONE, type RangeDays } from "@/server/services/visit-analytics";
import { MonthlyTrendChart } from "@/components/charts/monthly-trend-chart";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";

const num = (n: number) => n.toLocaleString("en-US");
const pct = (n: number) => `${Math.round(n * 100)}%`;
const time = (seconds: number) => (seconds < 60 ? `${Math.round(seconds)}s` : `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, "0")}s`);
const RANGE_LABEL: Record<RangeDays, string> = { 1: "Last 24 hours", 7: "Last 7 days", 28: "Last 28 days", 90: "Last 90 days" };

function Stat({ label, value, delta, lowerIsBetter, hint }: { label: string; value: string; delta: number | null; lowerIsBetter?: boolean; hint: string }) {
  const flat = delta != null && Math.round(delta * 100) === 0;
  const good = delta == null || flat ? null : lowerIsBetter ? delta < 0 : delta > 0;
  return (
    <div className="rounded-xl border border-border bg-card p-4" title={hint}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      <p className={cn("mt-1 flex items-center gap-1 text-xs", good == null ? "text-muted-foreground" : good ? "text-success" : "text-destructive")}>
        {delta == null ? "No earlier period to compare" : (
          <>{delta >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{delta >= 0 ? "+" : ""}{Math.round(delta * 100)}% vs the period before</>
        )}
      </p>
    </div>
  );
}

/** A ranked list with bars: the label, its share, and the numbers behind it. */
function Breakdown({ title, description, rows, unit = "sessions", format, empty, limit = 8 }: {
  title: string; description?: string; rows: Row[]; unit?: "sessions" | "visitors"; format?: (label: string) => string; empty: string; limit?: number;
}) {
  const top = rows.slice(0, limit);
  const max = Math.max(1, ...top.map((r) => r[unit]));
  const total = rows.reduce((n, r) => n + r[unit], 0) || 1;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="pb-6">
        {top.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
          <ul className="space-y-2.5">
            {top.map((r) => (
              <li key={r.label}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">{format ? format(r.label) : r.label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground"><span className="font-medium text-foreground">{num(r[unit])}</span> · {pct(r[unit] / total)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.max(2, (r[unit] / max) * 100)}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
        {rows.length > limit ? <p className="mt-3 text-xs text-muted-foreground">and {rows.length - limit} more</p> : null}
      </CardContent>
    </Card>
  );
}

function SessionTable({ title, description, head, rows, empty }: { title: string; description: string; head: string; rows: Row[]; empty: string }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent className="pb-6">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">{head}</th><th className="px-2 py-2 text-right font-medium">Visitors</th><th className="px-2 py-2 text-right font-medium">Sessions</th>
                <th className="px-2 py-2 text-right font-medium">Bounce</th><th className="py-2 pl-2 text-right font-medium">Avg. time</th>
              </tr></thead>
              <tbody>
                {rows.slice(0, 10).map((r) => (
                  <tr key={r.label} className="border-b border-border/60 last:border-0">
                    <td className="max-w-56 truncate py-2 pr-3">{r.label}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{num(r.visitors)}</td><td className="px-2 py-2 text-right tabular-nums">{num(r.sessions)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{pct(r.bounceRate)}</td><td className="py-2 pl-2 text-right tabular-nums">{time(r.avgSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export async function VisitorAnalytics({ range }: { range: RangeDays }) {
  const [r, watch] = await Promise.all([loadVisitReport(range), loadLocationWatch()]);
  const t = r.totals;
  const dayLabel = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const peakHour = Math.max(1, ...r.hours);
  const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
  const funnelTop = Math.max(1, r.funnel[0]!.count);

  return (
    <section aria-labelledby="visitors-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="visitors-heading" className="text-lg font-semibold tracking-tight">Visitors</h2>
          <p className="text-sm text-muted-foreground">
            {r.firstEver
              ? `Counted by ${"Traivr"} itself since ${r.firstEver.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}. No cookies. Staff, bots and test visits are left out. Times are US Eastern.`
              : "Counting starts with the first visit after this page went live. No cookies. Staff and bots are left out."}
          </p>
        </div>
        <nav aria-label="Date range" className="flex flex-wrap gap-1.5">
          {RANGES.map((d) => (
            <Link key={d} href={d === 28 ? "/admin/analytics" : `/admin/analytics?range=${d}`} aria-current={d === range ? "page" : undefined}
              className={cn("rounded-full border px-3 py-1 text-sm transition-colors", d === range ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>
              {RANGE_LABEL[d]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-card px-4 py-3 text-sm">
        <span className="flex items-center gap-2 font-medium">
          <span className={cn("size-2 rounded-full", r.realtime.activeNow > 0 ? "animate-pulse bg-success" : "bg-muted-foreground/40")} />
          <Activity className="size-4 text-muted-foreground" /> Right now
        </span>
        <span><span className="text-lg font-semibold tabular-nums">{r.realtime.activeNow}</span> on the site in the last 5 minutes</span>
        <span className="text-muted-foreground">{num(r.realtime.visitors30)} visitors and {num(r.realtime.views30)} page views in the last 30 minutes</span>
        {r.realtime.pages.length > 0 ? <span className="min-w-0 truncate text-muted-foreground">Looking at: {r.realtime.pages.map(([p, n]) => `${p} (${n})`).join(", ")}</span> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Visitors" value={num(t.visitors)} delta={r.deltas.visitors} hint="Different people per day. Someone who comes back on another day counts again." />
        <Stat label="Sessions" value={num(t.sessions)} delta={r.deltas.sessions} hint="Visits. A new session starts after 30 minutes away." />
        <Stat label="Page views" value={num(t.views)} delta={r.deltas.views} hint="Pages shown." />
        <Stat label="Bounce rate" value={pct(t.bounceRate)} delta={r.deltas.bounceRate} lowerIsBetter hint="Visits that saw one page and left. Lower is better." />
        <Stat label="Avg. session" value={time(t.avgSeconds)} delta={r.deltas.avgSeconds} hint="Average length of a visit." />
        <Stat label="Pages per session" value={t.viewsPerSession.toFixed(1)} delta={r.deltas.viewsPerSession} hint="Average pages seen in one visit." />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Visitors and page views</CardTitle><CardDescription>{RANGE_LABEL[range]}, by day.</CardDescription></CardHeader>
        <CardContent className="pb-6">
          {t.views === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">No visits in this period yet.</p> : (
            <MonthlyTrendChart
              data={r.daily.map((d) => ({ month: dayLabel(d.day), visitors: d.visitors, views: d.views }))}
              valueFormat="number"
              series={[{ key: "views", name: "Page views", color: "var(--chart-2)" }, { key: "visitors", name: "Visitors", color: "var(--chart-1)" }]}
            />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Breakdown title="How people found you" description="The channel each visit started from." rows={r.channels} empty="No visits yet." />
        <div className="lg:col-span-2"><SessionTable title="Traffic sources" description="The site or tagged link each visit came from. (direct) means typed, bookmarked or opened from an app." head="Source" rows={r.sources} empty="No visits yet." /></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SessionTable title="Campaigns" description="Visits from links tagged with utm_campaign, such as ads or email blasts." head="Campaign" rows={r.campaigns} empty="No tagged links have been used yet. Add ?utm_source=whatsapp&utm_campaign=december to a link you share and it shows up here." />
        <SessionTable title="Landing pages" description="The first page of each visit, and how many left without looking further." head="Page" rows={r.landing} empty="No visits yet." />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Pages</CardTitle><CardDescription>Every page people looked at. Entrances are visits that started there; exits are visits that ended there.</CardDescription></CardHeader>
        <CardContent className="pb-6">
          {r.pages.length === 0 ? <p className="text-sm text-muted-foreground">No visits yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Page</th><th className="px-2 py-2 text-right font-medium">Views</th><th className="px-2 py-2 text-right font-medium">Visitors</th>
                  <th className="px-2 py-2 text-right font-medium">Avg. time on page</th><th className="px-2 py-2 text-right font-medium">Entrances</th><th className="py-2 pl-2 text-right font-medium">Exits</th>
                </tr></thead>
                <tbody>
                  {r.pages.slice(0, 20).map((p) => (
                    <tr key={p.path} className="border-b border-border/60 last:border-0">
                      <td className="max-w-80 truncate py-2 pr-3 font-mono text-xs">{p.path}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{num(p.views)}</td><td className="px-2 py-2 text-right tabular-nums">{num(p.visitors)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{time(p.avgSeconds)}</td><td className="px-2 py-2 text-right tabular-nums">{num(p.entrances)}</td><td className="py-2 pl-2 text-right tabular-nums">{num(p.exits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {r.pages.length > 20 ? <p className="mt-3 text-xs text-muted-foreground">Showing the top 20 of {r.pages.length} pages.</p> : null}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <Breakdown title="Countries" description="Where visitors are, from their connection." rows={r.countries} unit="visitors" format={countryName} empty="No visits yet." />
        <Breakdown title="Cities" rows={r.cities} unit="visitors" empty="No visits yet." />
        <Breakdown title="Devices" rows={r.devices} unit="visitors" empty="No visits yet." />
        <Breakdown title="Browsers" rows={r.browsers} unit="visitors" empty="No visits yet." />
        <Breakdown title="Operating systems" rows={r.systems} unit="visitors" empty="No visits yet." />
        <Breakdown title="Languages" description="The language each visitor's browser is set to." rows={r.languages} unit="visitors" format={(l) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(l) ?? l; } catch { return l; } }} empty="No visits yet." />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Time of day</CardTitle><CardDescription>When visits start, US Eastern time.</CardDescription></CardHeader>
          <CardContent className="pb-6">
            <div className="flex h-32 items-end gap-1" role="img" aria-label={`Visits by hour. Busiest: ${hourLabel(r.hours.indexOf(Math.max(...r.hours)))}.`}>
              {r.hours.map((n, h) => (
                <div key={h} className="flex-1 rounded-t bg-primary/80" style={{ height: `${Math.max(2, (n / peakHour) * 100)}%`, opacity: n === 0 ? 0.2 : 1 }} title={`${hourLabel(h)}: ${n} visit${n === 1 ? "" : "s"}`} />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">From visitor to approved trainer</CardTitle><CardDescription>{RANGE_LABEL[range]}. Each step is counted in this period, so a step can be higher than the one before it.</CardDescription></CardHeader>
          <CardContent className="space-y-3 pb-6">
            {r.funnel.map((step, i) => {
              const prev = i > 0 ? r.funnel[i - 1]!.count : null;
              return (
                <div key={step.label}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span>{step.label}</span>
                    <span className="tabular-nums"><span className="font-medium">{num(step.count)}</span>{prev ? <span className="text-muted-foreground"> · {pct(step.count / prev)} of the step before</span> : null}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(step.count > 0 ? 2 : 0, (step.count / funnelTop) * 100))}%` }} /></div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><MapPin className="size-4" /> Where your users are</CardTitle>
          <CardDescription>
            Signed-in trainers and clients, from their connection at sign-up, sign-in and while they use the site. City-level at best, never GPS.
            An alert is a reason to look, not proof: people travel, and company VPNs are normal.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 pb-6">
          {watch.tracked === 0 ? (
            <p className="text-sm text-muted-foreground">No locations recorded yet. Each user&apos;s location is noted the next time they sign in or open a page.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {watch.byCountry.slice(0, 12).map(([code, n]) => (
                  <span key={code} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs"><Globe2 className="size-3.5 text-muted-foreground" />{countryName(code)} <span className="font-semibold tabular-nums">{n}</span></span>
                ))}
              </div>
              {watch.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">All {watch.tracked} users seen so far are where their sign-up, profile and ID say, with no sign of a VPN.</p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {watch.rows.slice(0, 50).map((u) => (
                    <li key={u.userId} className="flex flex-wrap items-start justify-between gap-3 px-3 py-3">
                      <div className="min-w-0">
                        <Link href={`/admin/trainers/${u.userId}`} className="font-medium hover:underline">{u.name}</Link>
                        <p className="truncate text-xs text-muted-foreground">{u.email} · now in {u.now || "an unknown place"} · seen {u.seenAt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: REPORT_TIME_ZONE })}</p>
                        <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">{u.alerts.map((a) => <li key={a.key}>{a.detail}</li>)}</ul>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {u.alerts.map((a) => <Badge key={a.key} variant={a.key === "vpn" ? "destructive" : "warning"}>{a.key === "vpn" ? <ShieldAlert className="mr-1 size-3" /> : null}{a.label}</Badge>)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
