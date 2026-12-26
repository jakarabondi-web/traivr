/**
 * The Analytics dashboard's numbers: filters, breakdowns, the chart series,
 * busy hours, the map and the visit log. Pure functions over sessions (see
 * visits.ts for what a session is), so every figure on the page is testable.
 */
import { buildSessions, channelOf, pagesOf, sourceOf, tally, totalsOf, type PageRow, type Row, type Session, type Totals, type View } from "./visits";

export const DIMS = ["country", "region", "city", "channel", "source", "campaign", "entry", "exit", "page", "device", "browser", "os", "screen", "language", "audience"] as const;
export type Dim = (typeof DIMS)[number];
export type Filters = Partial<Record<Dim, string>>;

export const DIM_LABEL: Record<Dim, string> = {
  country: "Country", region: "Region", city: "City", channel: "Channel", source: "Source", campaign: "Campaign",
  entry: "Entry page", exit: "Exit page", page: "Page", device: "Device", browser: "Browser", os: "Operating system",
  screen: "Screen size", language: "Language", audience: "Audience",
};

export const screenBucket = (w?: number | null) => (!w ? "Unknown" : w < 400 ? "Under 400 px (small phone)" : w < 768 ? "400–767 px (phone)" : w < 1024 ? "768–1023 px (tablet)" : w < 1440 ? "1024–1439 px (laptop)" : "1440 px and up (large screen)");

const first = (s: Session) => s.views[0]!;
const last = (s: Session) => s.views[s.views.length - 1]!;
const place = (name: string | null | undefined, country: string | null) => (name ? `${name}${country ? `, ${country}` : ""}` : null);

/** The value a visit has for a breakdown. Null means "not known", and is left out of that breakdown. */
export function dimOf(s: Session, d: Exclude<Dim, "page">): string | null {
  const f = first(s);
  switch (d) {
    case "country": return f.country;
    case "region": return place(f.region, f.country);
    case "city": return place(f.city, f.country);
    case "channel": return channelOf(f);
    case "source": return sourceOf(f);
    case "campaign": return f.utmCampaign;
    case "entry": return f.path;
    case "exit": return last(s).path;
    case "device": return f.device;
    case "browser": return f.browser;
    case "os": return f.os;
    case "screen": return screenBucket(f.screenWidth);
    case "language": return f.language;
    case "audience": return s.views.some((v) => v.signedIn) ? "Signed-in members" : "Visitors";
  }
}

/** Keeps the visits that match every filter. "page" matches a visit that saw the page at any point. */
export function applyFilters(sessions: Session[], filters: Filters): Session[] {
  const active = (Object.entries(filters) as [Dim, string][]).filter(([d, v]) => v && DIMS.includes(d));
  if (active.length === 0) return sessions;
  return sessions.filter((s) => active.every(([d, v]) => (d === "page" ? s.views.some((p) => p.path === v) : dimOf(s, d) === v)));
}

export function parseFilters(params: URLSearchParams): Filters {
  const out: Filters = {};
  for (const d of DIMS) {
    const v = params.get(`f.${d}`);
    if (v) out[d] = v.slice(0, 200);
  }
  return out;
}

/* ───────── dates ───────── */

/** The UTC instant at which a calendar day starts in a time zone. Correct across daylight-saving changes. */
export function zonedDayStart(ymd: string, timeZone: string): Date {
  const want = Date.parse(`${ymd}T00:00:00Z`);
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const wall = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  };
  let t = want;
  for (let i = 0; i < 3; i++) t += want - wall(t);
  return new Date(t);
}

export const ymdIn = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
export const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
export const isYmd = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

export const PRESETS = ["today", "yesterday", "7d", "28d", "90d", "12m"] as const;
export type Preset = (typeof PRESETS)[number];
export const PRESET_LABEL: Record<Preset, string> = { today: "Today", yesterday: "Yesterday", "7d": "7 days", "28d": "28 days", "90d": "90 days", "12m": "12 months" };

export function presetRange(preset: Preset, today: string): [string, string] {
  switch (preset) {
    case "today": return [today, today];
    case "yesterday": return [addDays(today, -1), addDays(today, -1)];
    case "7d": return [addDays(today, -6), today];
    case "28d": return [addDays(today, -27), today];
    case "90d": return [addDays(today, -89), today];
    case "12m": return [addDays(today, -364), today];
  }
}

/* ───────── chart ───────── */

export type Point = Totals & { key: string; label: string };
export type Grain = "hour" | "day" | "month";
export const grainFor = (days: number): Grain => (days <= 2 ? "hour" : days <= 120 ? "day" : "month");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hourName = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;

/** Every metric per hour, day or month between two calendar days. Empty buckets are zeros, so the line never skips. */
export function series(sessions: Session[], from: string, to: string, timeZone: string, grain: Grain = grainFor(daysBetween(from, to))): Point[] {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const keyOf = (d: Date) => {
    const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
    const day = `${p.year}-${p.month}-${p.day}`;
    return grain === "hour" ? `${day} ${p.hour}` : grain === "day" ? day : day.slice(0, 7);
  };
  const buckets = new Map<string, { label: string; list: Session[] }>();
  const many = daysBetween(from, to) > 1;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const [, m, d] = day.split("-").map(Number) as [number, number, number];
    if (grain === "hour") for (let h = 0; h < 24; h++) buckets.set(`${day} ${String(h).padStart(2, "0")}`, { label: many ? `${MONTHS[m - 1]} ${d}, ${hourName(h)}` : hourName(h), list: [] });
    else if (grain === "day") buckets.set(day, { label: `${MONTHS[m - 1]} ${d}`, list: [] });
    else if (!buckets.has(day.slice(0, 7))) buckets.set(day.slice(0, 7), { label: `${MONTHS[m - 1]} ${day.slice(2, 4)}`, list: [] });
  }
  for (const s of sessions) buckets.get(keyOf(s.start))?.list.push(s);
  return [...buckets.entries()].map(([key, b]) => ({ key, label: b.label, ...totalsOf(b.list) }));
}

/** Visits by weekday (0 = Monday) and hour of day, in the given time zone. */
export function heatmap(sessions: Session[], timeZone: string): number[][] {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23" });
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const s of sessions) {
    const p = Object.fromEntries(fmt.formatToParts(s.start).map((x) => [x.type, x.value]));
    const d = DAYS.indexOf(p.weekday ?? "");
    if (d >= 0) grid[d]![Number(p.hour) % 24]!++;
  }
  return grid;
}

/* ───────── map ───────── */

export type CityPoint = { city: string; country: string; lat: number; lon: number; visitors: number };

/** One dot per city, placed at the average of the positions seen for it. Cities with no known position are left off the map. */
export function cityPoints(sessions: Session[]): CityPoint[] {
  const cities = new Map<string, { city: string; country: string; lat: number; lon: number; n: number; visitors: Set<string> }>();
  for (const s of sessions) {
    const f = first(s);
    if (!f.city || !f.country || f.latitude == null || f.longitude == null) continue;
    const k = `${f.city}|${f.country}`;
    const c = cities.get(k) ?? cities.set(k, { city: f.city, country: f.country, lat: 0, lon: 0, n: 0, visitors: new Set() }).get(k)!;
    c.lat += f.latitude; c.lon += f.longitude; c.n++; c.visitors.add(s.visitorId);
  }
  return [...cities.values()].map((c) => ({ city: c.city, country: c.country, lat: c.lat / c.n, lon: c.lon / c.n, visitors: c.visitors.size })).sort((a, b) => b.visitors - a.visitors);
}

/* ───────── visit log ───────── */

export type LogRow = {
  id: string; start: string; country: string | null; city: string | null; device: string; browser: string; os: string;
  channel: string; source: string; entry: string; exit: string; pages: number; seconds: number; member: boolean;
};

export function visitLog(sessions: Session[], limit = 100): LogRow[] {
  return [...sessions].sort((a, b) => b.start.getTime() - a.start.getTime()).slice(0, limit).map((s) => {
    const f = first(s);
    return {
      id: `${s.visitorId}-${s.start.getTime()}`, start: s.start.toISOString(), country: f.country, city: f.city, device: f.device, browser: f.browser, os: f.os,
      channel: channelOf(f), source: sourceOf(f), entry: f.path, exit: last(s).path, pages: s.views.length, seconds: Math.round(s.durationMs / 1000), member: s.views.some((v) => v.signedIn),
    };
  });
}

/* ───────── the report ───────── */

const BREAKDOWNS = ["country", "region", "city", "channel", "source", "campaign", "entry", "exit", "device", "browser", "os", "screen", "language", "audience"] as const;
export type Breakdown = (typeof BREAKDOWNS)[number];

export type DashboardReport = {
  totals: Totals;
  previous: Totals | null;
  series: Point[];
  previousSeries: Point[] | null;
  by: Record<Breakdown, Row[]>;
  pages: PageRow[];
  cities: CityPoint[];
  heat: number[][];
  log: LogRow[];
};

export function dashboard(input: { views: View[]; previousViews: View[] | null; from: string; to: string; previousFrom: string; previousTo: string; filters: Filters; timeZone: string }): DashboardReport {
  const sessions = applyFilters(buildSessions(input.views), input.filters);
  const before = input.previousViews ? applyFilters(buildSessions(input.previousViews), input.filters) : null;
  const by = Object.fromEntries(BREAKDOWNS.map((d) => [d, tally(sessions, (s) => dimOf(s, d))])) as Record<Breakdown, Row[]>;
  const grain = grainFor(daysBetween(input.from, input.to));
  return {
    totals: totalsOf(sessions),
    previous: before ? totalsOf(before) : null,
    series: series(sessions, input.from, input.to, input.timeZone, grain),
    previousSeries: before ? series(before, input.previousFrom, input.previousTo, input.timeZone, grain) : null,
    by,
    pages: pagesOf(sessions),
    cities: cityPoints(sessions),
    heat: heatmap(sessions, input.timeZone),
    log: visitLog(sessions),
  };
}

/* ───────── CSV ───────── */

const cell = (v: string | number) => {
  // A leading =, +, - or @ would run as a formula when the file is opened in a spreadsheet.
  const s = typeof v === "number" ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (head: string[], rows: (string | number)[][]) => [head, ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n";

export function breakdownCsv(label: string, rows: Row[]): string {
  return toCsv([label, "Visitors", "Visits", "Page views", "Bounce rate %", "Avg. visit seconds"], rows.map((r) => [r.label, r.visitors, r.sessions, r.views, Math.round(r.bounceRate * 100), Math.round(r.avgSeconds)]));
}
export function pagesCsv(rows: PageRow[]): string {
  return toCsv(["Page", "Views", "Visitors", "Avg. seconds on page", "Entrances", "Exits"], rows.map((p) => [p.path, p.views, p.visitors, Math.round(p.avgSeconds), p.entrances, p.exits]));
}
