"use client";

/**
 * Admin → Analytics, the visitor side. One screen: live count, date range
 * with comparison, six headline numbers that drive the chart, a world map,
 * breakdown tables, busy hours, sign-ups and a visit log. Click a country,
 * a row or a visit's details and the whole page filters to it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Download, Loader2, RefreshCw, X } from "lucide-react";

import { DIM_LABEL, PRESETS, PRESET_LABEL, presetRange, type Breakdown, type Dim, type Filters, type Preset } from "@/lib/analytics/dashboard";
import type { PageRow, Row, Totals } from "@/lib/analytics/visits";
import type { Dashboard, Realtime } from "@/server/services/visit-analytics";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";
import { countryLabel, flag, WorldMap, type MapCountry } from "./world-map";

const num = (n: number) => n.toLocaleString("en-US");
const pct = (n: number) => `${Math.round(n * 100)}%`;
const dur = (s: number) => { const t = Math.round(s); return t < 60 ? `${t}s` : t < 3600 ? `${Math.floor(t / 60)}m ${String(t % 60).padStart(2, "0")}s` : `${Math.floor(t / 3600)}h ${Math.floor((t % 3600) / 60)}m`; };
const language = (l: string) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(l) ?? l; } catch { return l; } };

type Metric = keyof Totals;
const METRICS: { id: Metric; name: string; fmt: (n: number) => string; lowerIsBetter?: boolean; hint: string }[] = [
  { id: "visitors", name: "Visitors", fmt: num, hint: "Different people, counted once a day. Someone who returns on another day counts again." },
  { id: "sessions", name: "Visits", fmt: num, hint: "A visit ends after 30 minutes with no activity." },
  { id: "views", name: "Page views", fmt: num, hint: "Every page opened." },
  { id: "viewsPerSession", name: "Pages per visit", fmt: (n) => n.toFixed(1), hint: "Average pages opened in a visit." },
  { id: "avgSeconds", name: "Avg. visit time", fmt: dur, hint: "Average length of a visit." },
  { id: "bounceRate", name: "Bounce rate", fmt: pct, lowerIsBetter: true, hint: "Visits that saw one page and left. Lower is better." },
];

/** How a breakdown value is shown: a flag and country name, a language name, and so on. */
function show(dim: Dim, value: string) {
  if (dim === "country") return `${flag(value)} ${countryLabel(value)}`;
  if (dim === "city" || dim === "region") { const i = value.lastIndexOf(", "); return i < 0 ? value : `${flag(value.slice(i + 2))} ${value.slice(0, i)}`; }
  if (dim === "language") return language(value);
  return value;
}

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
      {options.map(([id, name]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors", value === id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
          {name}
        </button>
      ))}
    </div>
  );
}

const CsvLink = ({ href }: { href: string }) => (
  <a href={href} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground" download>
    <Download className="size-3.5" /> CSV
  </a>
);

function BreakdownTable({ dim, rows, onPick, active, compact }: { dim: Breakdown; rows: Row[]; onPick: (dim: Dim, value: string) => void; active?: string; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const first = compact ? 10 : 8;
  const shown = all ? rows.slice(0, 200) : rows.slice(0, first);
  const total = rows.reduce((n, r) => n + r.visitors, 0) || 1;
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{dim === "campaign" ? "No tagged links were used in this period. Add ?utm_source=whatsapp&utm_campaign=january to a link you share and it shows up here." : "Nothing in this period."}</p>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">{DIM_LABEL[dim]}</th><th className="px-2 py-2 text-right font-medium">Visitors</th>
            {compact ? <th className="py-2 pl-2 text-right font-medium">Share</th> : (
              <><th className="px-2 py-2 text-right font-medium">Visits</th><th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Bounce</th><th className="hidden whitespace-nowrap py-2 pl-2 text-right font-medium sm:table-cell">Avg. time</th></>
            )}
          </tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.label} className={cn("group border-t border-border/60", active === r.label && "bg-accent/60")}>
                <td className="relative max-w-0 py-0 pr-3" style={{ width: compact ? "70%" : "55%" }}>
                  <button type="button" onClick={() => onPick(dim, r.label)} title={`Filter the page to ${r.label}`} className="relative block w-full truncate rounded-sm px-2 py-2 text-left">
                    <span aria-hidden className="absolute inset-y-1 left-0 rounded-sm bg-primary/12 transition-colors group-hover:bg-primary/20" style={{ width: `${Math.max(1.5, (r.visitors / max) * 100)}%` }} />
                    <span className="relative">{show(dim, r.label)}</span>
                  </button>
                </td>
                <td className="px-2 py-2 text-right font-medium tabular-nums">{num(r.visitors)}</td>
                {compact ? <td className="py-2 pl-2 text-right tabular-nums text-muted-foreground">{pct(r.visitors / total)}</td> : (
                  <><td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{num(r.sessions)}</td><td className="hidden px-2 py-2 text-right tabular-nums text-muted-foreground sm:table-cell">{pct(r.bounceRate)}</td><td className="hidden whitespace-nowrap py-2 pl-2 text-right tabular-nums text-muted-foreground sm:table-cell">{dur(r.avgSeconds)}</td></>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > first ? <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-xs font-medium text-primary hover:underline">{all ? "Show fewer" : `Show all ${num(rows.length)}`}</button> : null}
    </>
  );
}

function PagesTable({ rows, onPick, active }: { rows: PageRow[]; onPick: (dim: Dim, value: string) => void; active?: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows.slice(0, 200) : rows.slice(0, 8);
  const max = Math.max(1, ...rows.map((r) => r.views));
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Nothing in this period.</p>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Page</th><th className="px-2 py-2 text-right font-medium">Views</th><th className="px-2 py-2 text-right font-medium">Visitors</th>
            <th className="hidden whitespace-nowrap px-2 py-2 text-right font-medium sm:table-cell">Avg. time</th><th className="hidden px-2 py-2 text-right font-medium md:table-cell">Entrances</th><th className="hidden py-2 pl-2 text-right font-medium md:table-cell">Exits</th>
          </tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.path} className={cn("group border-t border-border/60", active === p.path && "bg-accent/60")}>
                <td className="relative max-w-0 py-0 pr-3" style={{ width: "50%" }}>
                  <button type="button" onClick={() => onPick("page", p.path)} title={`Filter to visits that saw ${p.path}`} className="relative block w-full truncate rounded-sm px-2 py-2 text-left font-mono text-xs">
                    <span aria-hidden className="absolute inset-y-1 left-0 rounded-sm bg-primary/12 group-hover:bg-primary/20" style={{ width: `${Math.max(1.5, (p.views / max) * 100)}%` }} />
                    <span className="relative">{p.path}</span>
                  </button>
                </td>
                <td className="px-2 py-2 text-right font-medium tabular-nums">{num(p.views)}</td><td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{num(p.visitors)}</td>
                <td className="hidden px-2 py-2 text-right tabular-nums text-muted-foreground sm:table-cell">{dur(p.avgSeconds)}</td>
                <td className="hidden px-2 py-2 text-right tabular-nums text-muted-foreground md:table-cell">{num(p.entrances)}</td><td className="hidden py-2 pl-2 text-right tabular-nums text-muted-foreground md:table-cell">{num(p.exits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 8 ? <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-xs font-medium text-primary hover:underline">{all ? "Show fewer" : `Show all ${num(rows.length)}`}</button> : null}
    </>
  );
}

/** A card with tabs, one breakdown per tab, and a CSV download of the tab on screen. */
function Panel({ title, description, tabs, data, onPick, filters, csv }: {
  title: string; description: string; tabs: [Breakdown | "pages", string][]; data: Dashboard; onPick: (dim: Dim, value: string) => void; filters: Filters; csv: (table: string) => string;
}) {
  const [tab, setTab] = useState(tabs[0]![0]);
  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex items-start justify-between gap-3">
          <div><CardTitle className="text-base">{title}</CardTitle><CardDescription>{description}</CardDescription></div>
          <CsvLink href={csv(tab)} />
        </div>
        <Chips value={tab} options={tabs} onChange={setTab} label={title} />
      </CardHeader>
      <CardContent className="pb-5">
        {tab === "pages" ? <PagesTable rows={data.pages} onPick={onPick} active={filters.page} /> : <BreakdownTable key={tab} dim={tab} rows={data.by[tab]} onPick={onPick} active={filters[tab]} />}
      </CardContent>
    </Card>
  );
}

function LiveStrip({ live, onPick }: { live: Realtime | null; onPick: (dim: Dim, value: string) => void }) {
  const [open, setOpen] = useState(false);
  const peak = Math.max(1, ...(live?.perMinute ?? [1]));
  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="relative flex size-2.5">
            {live && live.now > 0 ? <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" /> : null}
            <span className={cn("relative inline-flex size-2.5 rounded-full", live && live.now > 0 ? "bg-success" : "bg-muted-foreground/40")} />
          </span>
          <div><p className="text-2xl font-semibold leading-none tabular-nums">{live ? num(live.now) : "–"}</p><p className="mt-1 text-xs text-muted-foreground">on the site right now</p></div>
        </div>
        <div className="flex h-9 items-end gap-px" role="img" aria-label={live ? `Page views per minute over the last 30 minutes: ${live.views30} in total.` : "Loading"}>
          {(live?.perMinute ?? Array.from({ length: 30 }, () => 0)).map((n, i) => <span key={i} className={cn("w-1.5 rounded-t-sm", n ? "bg-primary" : "bg-muted")} style={{ height: `${Math.max(8, (n / peak) * 100)}%` }} title={`${29 - i} min ago: ${n} page view${n === 1 ? "" : "s"}`} />)}
        </div>
        <p className="text-sm text-muted-foreground">{live ? <><span className="font-medium text-foreground">{num(live.last30)}</span> visitors and <span className="font-medium text-foreground">{num(live.views30)}</span> page views in the last 30 minutes</> : "Checking who is on the site…"}</p>
        {live && live.pages[0] ? <p className="min-w-0 truncate text-sm text-muted-foreground">Most are on <span className="font-mono text-xs text-foreground">{live.pages[0].path}</span></p> : null}
        {live && live.active.length > 0 ? <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="ml-auto text-xs font-medium text-primary hover:underline">{open ? "Hide" : "See who"}</button> : null}
      </div>
      {open && live && live.active.length > 0 ? (
        <ul className="grid gap-x-6 border-t border-border px-4 py-2 text-sm sm:grid-cols-2">
          {live.active.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-3 border-b border-border/50 py-1.5 last:border-0">
              <span className="min-w-0 truncate">
                {v.country ? <button type="button" className="hover:underline" onClick={() => onPick("country", v.country!)}>{flag(v.country)} {v.city ? `${v.city}, ` : ""}{countryLabel(v.country)}</button> : "🌐 Unknown place"}
                <span className="text-muted-foreground"> · {v.device} · {v.browser}{v.member ? " · signed in" : ""}</span>
              </span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{v.path} · {v.secondsAgo < 60 ? "now" : `${Math.floor(v.secondsAgo / 60)}m ago`}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAY_NAMES = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
const hourName = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;

function BusyHours({ heat }: { heat: number[][] }) {
  const max = Math.max(1, ...heat.flat());
  let best = { d: 0, h: 0, n: 0 };
  heat.forEach((row, d) => row.forEach((n, h) => { if (n > best.n) best = { d, h, n }; }));
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[520px] gap-[3px]" style={{ gridTemplateColumns: "2.25rem repeat(24, minmax(0, 1fr))" }} role="img" aria-label={best.n ? `Busiest time: ${WEEKDAYS[best.d]} around ${hourName(best.h)}, with ${best.n} visits.` : "No visits in this period."}>
          {heat.map((row, d) => (
            <div key={d} className="contents">
              <span className="self-center text-[11px] text-muted-foreground">{WEEKDAYS[d]}</span>
              {row.map((n, h) => <span key={h} className="h-6 rounded-[3px]" title={`${WEEKDAYS[d]} ${hourName(h)}: ${n} visit${n === 1 ? "" : "s"}`} style={{ background: n ? `color-mix(in oklch, var(--primary) ${Math.round(18 + Math.sqrt(n / max) * 82)}%, var(--muted))` : "var(--muted)" }} />)}
            </div>
          ))}
          <span />
          {Array.from({ length: 24 }, (_, h) => <span key={h} className="text-center text-[10px] text-muted-foreground">{h % 3 === 0 ? hourName(h) : ""}</span>)}
        </div>
      </div>
      {best.n ? <p className="mt-3 text-sm text-muted-foreground">Busiest: <span className="font-medium text-foreground">{WEEKDAY_NAMES[best.d]} around {hourName(best.h)}</span>. A good time to post links or send email.</p> : null}
    </div>
  );
}

export function AnalyticsDashboard({ initial, preset: initialPreset, members, membersTracked, timeZone, timeZoneName }: {
  initial: Dashboard; preset: Preset | ""; members: MapCountry[]; membersTracked: number; timeZone: string; timeZoneName: string;
}) {
  const [data, setData] = useState(initial);
  const [from, setFrom] = useState(initial.from), [to, setTo] = useState(initial.to);
  const [preset, setPreset] = useState<Preset | "">(initialPreset);
  const [compare, setCompare] = useState(initial.compare);
  const [filters, setFilters] = useState<Filters>(initial.filters);
  const [metric, setMetric] = useState<Metric>("visitors");
  const [mapMode, setMapMode] = useState<"countries" | "cities" | "members">("countries");
  const [live, setLive] = useState<Realtime | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const firstRun = useRef(true);
  const today = initial.today;

  const qs = useMemo(() => {
    const u = new URLSearchParams({ from, to, compare: compare ? "1" : "0" });
    for (const [k, v] of Object.entries(filters)) if (v) u.set(`f.${k}`, v);
    return u.toString();
  }, [from, to, compare, filters]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError("");
    try {
      const r = await fetch(`/api/admin/analytics?${qs}`, { signal, cache: "no-store" });
      if (!r.ok) throw new Error(r.status === 404 ? "You've been signed out. Sign in again to see this page." : "Couldn't load the numbers. Try Refresh.");
      setData(await r.json());
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally { setLoading(false); }
  }, [qs]);

  useEffect(() => {
    const u = new URL(window.location.href);
    u.search = qs + (preset ? `&preset=${preset}` : "");
    window.history.replaceState(null, "", u);
    // The first numbers came with the page; fetch only when something changes.
    if (firstRun.current) { firstRun.current = false; return; }
    const c = new AbortController();
    void load(c.signal);
    return () => c.abort();
  }, [load, qs, preset]);

  // A range that includes today keeps itself fresh; the live strip checks more often. Both pause in a hidden tab.
  useEffect(() => {
    if (to !== today) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 120_000);
    return () => clearInterval(t);
  }, [load, to, today]);
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible") void fetch("/api/admin/analytics?view=realtime", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setLive(j)).catch(() => undefined); };
    go();
    const t = setInterval(go, 20_000);
    return () => clearInterval(t);
  }, []);

  const pickPreset = (p: Preset) => { const [a, b] = presetRange(p, today); setPreset(p); setFrom(a); setTo(b); };
  const pick = useCallback((dim: Dim, value: string) => setFilters((f) => (f[dim] === value ? Object.fromEntries(Object.entries(f).filter(([k]) => k !== dim)) : { ...f, [dim]: value })), []);
  const drop = (dim: Dim) => setFilters((f) => Object.fromEntries(Object.entries(f).filter(([k]) => k !== dim)));
  const csv = (table: string) => `/api/admin/analytics?view=csv&table=${table}&${qs}`;
  const at = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  const m = METRICS.find((x) => x.id === metric)!;
  const chart = data.series.map((p, i) => ({ label: p.label, now: p[metric], before: data.previousSeries?.[i]?.[metric] ?? null, beforeLabel: data.previousSeries?.[i]?.label }));
  const showMembers = mapMode === "members";
  const mapCountries: MapCountry[] = showMembers ? members : data.by.country.map((r) => ({ key: r.label, value: r.visitors }));
  const sideRows = mapMode === "cities" ? data.by.city : data.by.country;
  const filterCount = Object.keys(filters).length;
  const funnelTop = Math.max(1, data.funnel[0]?.count ?? 1);
  const noVisits = data.totals.sessions === 0;

  return (
    <section aria-labelledby="visitors-heading" className="space-y-6">
      <div>
        <h2 id="visitors-heading" className="text-lg font-semibold tracking-tight">Visitors</h2>
        <p className="text-sm text-muted-foreground">
          {data.countingSince ? `Counted by Traivr itself since ${new Date(data.countingSince).toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" })}. ` : "Counting starts with the first visit after this page went live. "}
          No cookies. Staff and bots are left out. Times are {timeZoneName}.
        </p>
      </div>

      <LiveStrip live={live} onPick={pick} />

      {/* Range, comparison and active filters */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div role="group" aria-label="Date range" className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button key={p} type="button" aria-pressed={preset === p} onClick={() => pickPreset(p)}
                className={cn("rounded-full border px-3 py-1 text-sm transition-colors", preset === p ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>{PRESET_LABEL[p]}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-1.5 text-muted-foreground">From <input type="date" value={from} max={to} onChange={(e) => { if (e.target.value) { setPreset(""); setFrom(e.target.value); } }} className="rounded-md border border-border bg-background px-2 py-1 text-foreground" /></label>
            <label className="flex items-center gap-1.5 text-muted-foreground">To <input type="date" value={to} min={from} max={today} onChange={(e) => { if (e.target.value) { setPreset(""); setTo(e.target.value); } }} className="rounded-md border border-border bg-background px-2 py-1 text-foreground" /></label>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="size-4 accent-[var(--primary)]" /> Compare with the period before</label>
          <button type="button" onClick={() => void load()} disabled={loading} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-sm hover:bg-accent disabled:opacity-60">
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Refresh
          </button>
        </div>
        {filterCount > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-sm" aria-label="Active filters">
            <span className="text-muted-foreground">Showing only</span>
            {(Object.entries(filters) as [Dim, string][]).map(([d, v]) => (
              <button key={d} type="button" onClick={() => drop(d)} aria-label={`Remove filter: ${DIM_LABEL[d]} ${v}`} className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-primary hover:bg-primary/20">
                <span className="font-medium">{DIM_LABEL[d]}:</span> {show(d, v)} <X className="size-3.5" />
              </button>
            ))}
            {filterCount > 1 ? <button type="button" onClick={() => setFilters({})} className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">Clear all</button> : null}
          </div>
        ) : <p className="text-xs text-muted-foreground">Click a country on the map, or any row below, to narrow the whole page to it.</p>}
      </div>

      {error ? <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p> : null}
      {data.truncated ? <p className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">This range holds more visits than one screen can add up, so the oldest are left out. Pick a shorter range for exact numbers.</p> : null}

      <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
        {/* Headline numbers: each one is a tab for the chart */}
        <div role="tablist" aria-label="Choose what the chart shows" className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          {METRICS.map((x) => {
            const before = data.previous?.[x.id];
            const delta = before == null || before === 0 ? null : (data.totals[x.id] - before) / before;
            const flat = delta != null && Math.round(delta * 100) === 0;
            const good = delta == null || flat ? null : x.lowerIsBetter ? delta < 0 : delta > 0;
            return (
              <button key={x.id} type="button" role="tab" aria-selected={metric === x.id} onClick={() => setMetric(x.id)} title={x.hint}
                className={cn("rounded-xl border bg-card p-4 text-left transition-shadow hover:shadow-sm", metric === x.id ? "border-primary ring-1 ring-primary" : "border-border")}>
                <p className="text-xs text-muted-foreground">{x.name}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{x.fmt(data.totals[x.id])}</p>
                {compare ? (
                  <p className={cn("mt-1 flex flex-wrap items-center gap-x-1 text-xs", good == null ? "text-muted-foreground" : good ? "text-success" : "text-destructive")}>
                    {!data.comparable ? "No earlier period yet" : delta == null ? "New" : (
                      <>{delta >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{delta >= 0 ? "+" : ""}{Math.round(delta * 100)}%<span className="text-muted-foreground">from {x.fmt(before!)}</span></>
                    )}
                  </p>
                ) : null}
              </button>
            );
          })}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{m.name} over time</CardTitle>
            <CardDescription>{m.hint}{data.previousSeries ? " The dashed line is the period before." : ""}</CardDescription>
          </CardHeader>
          <CardContent className="pb-5">
            {noVisits ? <p className="py-12 text-center text-sm text-muted-foreground">No visits {filterCount ? "match these filters" : "in this period"}.</p> : (
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs><linearGradient id="an-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--primary)" stopOpacity={0.28} /><stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02} /></linearGradient></defs>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} stroke="var(--muted-foreground)" minTickGap={28} />
                  <YAxis tickLine={false} axisLine={false} fontSize={12} width={48} stroke="var(--muted-foreground)" allowDecimals={metric === "viewsPerSession"} tickFormatter={(v: number) => (metric === "bounceRate" ? pct(v) : metric === "avgSeconds" ? dur(v) : metric === "viewsPerSession" ? v.toFixed(1) : num(v))} />
                  <Tooltip
                    cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
                    contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                    formatter={(value, name, item) => [m.fmt(Number(value)), name === "before" ? `Period before${(item?.payload as { beforeLabel?: string })?.beforeLabel ? ` (${(item.payload as { beforeLabel?: string }).beforeLabel})` : ""}` : m.name]}
                  />
                  {data.previousSeries ? <Line type="monotone" dataKey="before" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls /> : null}
                  <Area type="monotone" dataKey="now" stroke="var(--primary)" strokeWidth={2} fill="url(#an-fill)" dot={chart.length <= 31 ? { r: 2.5, fill: "var(--primary)", strokeWidth: 0 } : false} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* The map */}
        <Card>
          <CardHeader className="gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base">{showMembers ? "Where your signed-in users are" : "Where visitors are"}</CardTitle>
                <CardDescription>
                  {showMembers ? `The latest location of ${num(membersTracked)} trainers and clients, from sign-up, sign-in and while they use the site. This view ignores the dates and filters above.` : "From each visitor's connection. City-level at best, never GPS. Click a country or city to filter the page."}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Chips value={mapMode} options={[["countries", "Countries"], ["cities", "Cities"], ["members", "Your users"]]} onChange={setMapMode} label="Map view" />
                {!showMembers ? <CsvLink href={csv(mapMode === "cities" ? "city" : "country")} /> : null}
              </div>
            </div>
          </CardHeader>
          <CardContent className="grid gap-6 pb-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,2fr)]">
            <WorldMap
              countries={mapCountries} cities={showMembers ? [] : data.cities.map((c) => ({ ...c, value: c.visitors }))}
              mode={mapMode === "cities" ? "cities" : "countries"} unit={showMembers ? ["user", "users"] : ["visitor", "visitors"]}
              selected={filters.country} onPickCountry={showMembers ? undefined : (a2) => pick("country", a2)} onPickCity={(c) => pick("city", `${c.city}, ${c.country}`)}
            />
            <div className="min-w-0">
              {showMembers ? (
                members.length === 0 ? <p className="text-sm text-muted-foreground">No locations recorded yet. Each user&apos;s location is noted the next time they sign in or open a page.</p> : (
                  <ol className="space-y-1.5 text-sm">
                    {members.slice(0, 12).map((c) => (
                      <li key={c.key} className="flex items-center justify-between gap-3"><span className="truncate">{flag(c.key)} {countryLabel(c.key)}</span><span className="font-medium tabular-nums">{num(c.value)}</span></li>
                    ))}
                    {members.length > 12 ? <li className="text-xs text-muted-foreground">and {members.length - 12} more countries</li> : null}
                  </ol>
                )
              ) : (
                <>
                  <p className="mb-1 text-xs text-muted-foreground">{num(data.by.country.length)} {data.by.country.length === 1 ? "country" : "countries"} · {num(data.by.city.length)} {data.by.city.length === 1 ? "city" : "cities"}</p>
                  <BreakdownTable key={mapMode} compact dim={mapMode === "cities" ? "city" : "country"} rows={sideRows} onPick={pick} active={mapMode === "cities" ? filters.city : filters.country} />
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Where visits come from" description="What brought each visit to the site." tabs={[["channel", "Channels"], ["source", "Sites and links"], ["campaign", "Campaigns"]]} data={data} onPick={pick} filters={filters} csv={csv} />
          <Panel title="Pages" description="What people looked at, where visits start and where they end." tabs={[["pages", "All pages"], ["entry", "Entry pages"], ["exit", "Exit pages"]]} data={data} onPick={pick} filters={filters} csv={csv} />
          <Panel title="Devices" description="What visitors use to open the site." tabs={[["device", "Device"], ["browser", "Browser"], ["os", "System"], ["screen", "Screen size"]]} data={data} onPick={pick} filters={filters} csv={csv} />
          <Panel title="Audience" description="Who they are, as far as a browser tells." tabs={[["audience", "Visitors and members"], ["language", "Language"], ["region", "Region"]]} data={data} onPick={pick} filters={filters} csv={csv} />
        </div>

        <Card>
          <CardHeader><CardTitle className="text-base">When people visit</CardTitle><CardDescription>Visits by day of the week and hour, {timeZoneName}. Darker is busier.</CardDescription></CardHeader>
          <CardContent className="pb-5"><BusyHours heat={data.heat} /></CardContent>
        </Card>

        {/* Sign-ups */}
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div><CardTitle className="text-base">New trainer sign-ups</CardTitle><CardDescription>{num(data.signupTotal)} in this period{filters.country ? ` from ${countryLabel(filters.country)}` : ""}. Who, from where, on what device, and the link that brought them.</CardDescription></div>
              <CsvLink href={csv("signups")} />
            </div>
          </CardHeader>
          <CardContent className="pb-5">
            {data.signups.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No sign-ups in this period.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Who</th><th className="px-2 py-2 font-medium">Signed up from</th><th className="hidden px-2 py-2 font-medium md:table-cell">Device</th><th className="hidden px-2 py-2 font-medium sm:table-cell">Came from</th><th className="px-2 py-2 font-medium">Stage</th><th className="py-2 pl-2 text-right font-medium">When</th></tr></thead>
                  <tbody>
                    {data.signups.slice(0, 15).map((u) => (
                      <tr key={u.id} className="border-t border-border/60 align-top">
                        <td className="max-w-48 py-2 pr-3"><Link href={`/admin/trainers/${u.id}`} className="block truncate font-medium hover:underline">{u.name || u.email}</Link><span className="block truncate text-xs text-muted-foreground">{u.email}</span></td>
                        <td className="whitespace-nowrap px-2 py-2">{u.country ? <button type="button" className="text-left hover:underline" onClick={() => pick("country", u.country!)}>{flag(u.country)} {u.city ? `${u.city}, ` : ""}{countryLabel(u.country)}</button> : <span className="text-muted-foreground">Not recorded</span>}</td>
                        <td className="hidden whitespace-nowrap px-2 py-2 text-muted-foreground md:table-cell">{u.device ? `${u.device} · ${u.browser}` : "—"}</td>
                        <td className="hidden px-2 py-2 text-muted-foreground sm:table-cell">{u.source ?? (u.invited ? "invite" : "—")}</td>
                        <td className="whitespace-nowrap px-2 py-2">{u.stage}</td>
                        <td className="whitespace-nowrap py-2 pl-2 text-right text-xs text-muted-foreground">{at(u.at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data.signupTotal > 15 ? <p className="mt-3 text-xs text-muted-foreground">Showing the newest 15 of {num(data.signupTotal)}. <Link href="/admin/trainers?sort=newest" className="font-medium text-primary hover:underline">See all trainers</Link></p> : null}
          </CardContent>
        </Card>
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">From visitor to approved trainer</CardTitle><CardDescription>Everyone in this period, whatever the page is filtered to. Each step is counted separately, so one can be higher than the step before.</CardDescription></CardHeader>
            <CardContent className="space-y-3 pb-5">
              {data.funnel.map((step, i) => {
                const prev = i > 0 ? data.funnel[i - 1]!.count : null;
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
          <Card>
            <CardHeader><CardTitle className="text-base">Which links bring sign-ups</CardTitle><CardDescription>Sign-ups in this period by the tagged or invite link they followed, and how far they got.</CardDescription></CardHeader>
            <CardContent className="pb-5">
              {data.signupSources.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No sign-ups in this period.</p> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">Link</th><th className="px-2 py-2 text-right font-medium">Signed up</th><th className="px-2 py-2 text-right font-medium">Applied</th><th className="py-2 pl-2 text-right font-medium">Approved</th></tr></thead>
                  <tbody>
                    {data.signupSources.slice(0, 12).map((s) => (
                      <tr key={s.label} className="border-t border-border/60"><td className="max-w-40 truncate py-2 pr-3">{s.label}</td><td className="px-2 py-2 text-right font-medium tabular-nums">{num(s.signups)}</td><td className="px-2 py-2 text-right tabular-nums text-muted-foreground">{num(s.applied)}</td><td className="py-2 pl-2 text-right tabular-nums text-muted-foreground">{num(s.approved)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Visit log */}
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div><CardTitle className="text-base">Recent visits</CardTitle><CardDescription>The latest {num(Math.min(data.log.length, 100))} visits in this period, one row each. Visitors are anonymous: there is no name or IP address behind a row.</CardDescription></div>
              <CsvLink href={csv("log")} />
            </div>
          </CardHeader>
          <CardContent className="pb-5">
            {data.log.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No visits {filterCount ? "match these filters" : "in this period"}.</p> : <VisitLog rows={data.log} at={at} onPick={pick} />}
          </CardContent>
        </Card>
      </div>

      {/* The filter stays in sight while scrolling, so it's always clear the numbers are narrowed. */}
      {filterCount > 0 ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-sm shadow-lg">
            <span className="text-muted-foreground">Showing only</span>
            {(Object.entries(filters) as [Dim, string][]).map(([d, v]) => <span key={d} className="max-w-48 truncate font-medium">{show(d, v)}</span>)}
            <button type="button" onClick={() => setFilters({})} className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90"><X className="size-3.5" /> Show everything</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function VisitLog({ rows, at, onPick }: { rows: Dashboard["log"]; at: (iso: string) => string; onPick: (dim: Dim, value: string) => void }) {
  const [count, setCount] = useState(12);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-3 font-medium">When</th><th className="px-2 py-2 font-medium">Where</th><th className="hidden px-2 py-2 font-medium md:table-cell">Device</th><th className="px-2 py-2 font-medium">Came from</th><th className="hidden px-2 py-2 font-medium lg:table-cell">Started on</th><th className="px-2 py-2 text-right font-medium">Pages</th><th className="py-2 pl-2 text-right font-medium">Time</th></tr></thead>
          <tbody>
            {rows.slice(0, count).map((v) => (
              <tr key={v.id} className="border-t border-border/60">
                <td className="whitespace-nowrap py-2 pr-3 text-xs text-muted-foreground">{at(v.start)}</td>
                <td className="max-w-44 truncate px-2 py-2">{v.country ? <button type="button" className="hover:underline" onClick={() => onPick("country", v.country!)}>{flag(v.country)} {v.city ? `${v.city}, ` : ""}{countryLabel(v.country)}</button> : "🌐 Unknown"}{v.member ? <span className="ml-1.5 rounded bg-primary/10 px-1 py-0.5 text-[10px] font-medium text-primary">signed in</span> : null}</td>
                <td className="hidden px-2 py-2 text-muted-foreground md:table-cell"><button type="button" className="hover:underline" onClick={() => onPick("device", v.device)}>{v.device}</button> · {v.browser} · {v.os}</td>
                <td className="max-w-36 truncate px-2 py-2"><button type="button" className="hover:underline" onClick={() => onPick("source", v.source)}>{v.source}</button></td>
                <td className="hidden max-w-44 truncate px-2 py-2 font-mono text-xs lg:table-cell">{v.entry}</td>
                <td className="px-2 py-2 text-right tabular-nums">{v.pages}</td>
                <td className="py-2 pl-2 text-right tabular-nums text-muted-foreground">{dur(v.seconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > count ? <button type="button" onClick={() => setCount((n) => n + 25)} className="mt-2 text-xs font-medium text-primary hover:underline">Show more</button> : null}
    </>
  );
}
