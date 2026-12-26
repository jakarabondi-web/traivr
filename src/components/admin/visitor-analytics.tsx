import Link from "next/link";
import { Globe2, MapPin, ShieldAlert } from "lucide-react";

import { countryName } from "@/lib/security/location";
import { PRESETS, parseFilters, presetRange, ymdIn, type Preset } from "@/lib/analytics/dashboard";
import { loadDashboard, loadLocationWatch, REPORT_TIME_ZONE } from "@/server/services/visit-analytics";
import { AnalyticsDashboard } from "@/components/admin/analytics/dashboard";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export type AnalyticsQuery = Record<string, string | string[] | undefined>;

/** The visitor half of Admin → Analytics: the live dashboard, then the location alerts for signed-in users. */
export async function VisitorAnalytics({ query }: { query: AnalyticsQuery }) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (typeof v === "string") params.set(k, v);
  const asked = params.get("preset");
  const custom = params.has("from") && !asked;
  const preset: Preset | "" = (PRESETS as readonly string[]).includes(asked ?? "") ? (asked as Preset) : custom ? "" : "28d";
  const [from, to] = preset ? presetRange(preset, ymdIn(new Date(), REPORT_TIME_ZONE)) : [params.get("from"), params.get("to")];

  const [initial, watch] = await Promise.all([
    loadDashboard({ from, to, compare: params.get("compare") !== "0", filters: parseFilters(params) }),
    loadLocationWatch(),
  ]);

  return (
    <div className="space-y-6">
      <AnalyticsDashboard
        initial={initial} preset={preset} timeZone={REPORT_TIME_ZONE} timeZoneName="US Eastern"
        members={watch.byCountry.map(([key, value]) => ({ key, value }))} membersTracked={watch.tracked}
      />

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
    </div>
  );
}
