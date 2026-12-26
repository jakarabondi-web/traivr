/**
 * Visit statistics, computed from page views.
 *
 * Everything here is a pure function over rows, so the numbers on the
 * Analytics page can be tested without a browser or a database. The
 * definitions follow Google Analytics where it has one:
 *   session  = one visitor's page views with no gap longer than 30 minutes
 *   bounce   = a session with a single page view
 *   visitors = distinct visitor ids (ids change daily, so a person who
 *              returns on three days counts three times: "daily visitors")
 */

export type View = {
  createdAt: Date;
  visitorId: string;
  path: string;
  referrerHost: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  country: string | null;
  region?: string | null;
  city: string | null;
  latitude?: number | null;
  longitude?: number | null;
  device: string;
  browser: string;
  os: string;
  language: string | null;
  screenWidth?: number | null;
  signedIn?: boolean;
  durationMs: number | null;
};

export const SESSION_GAP_MS = 30 * 60 * 1000;

const BOT = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|pingdom|uptime|scan|fetch|curl|wget|python|axios|postman|whatsapp|facebookexternalhit|vercel/i;
export const isBot = (ua: string) => !ua || BOT.test(ua);

export function parseUserAgent(ua: string): { device: string; browser: string; os: string } {
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS"
    : /Android/.test(ua) ? "Android"
    : /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS"
    : /CrOS/.test(ua) ? "ChromeOS"
    : /Linux/.test(ua) ? "Linux" : "Other";
  const browser = /Edg\//.test(ua) ? "Edge"
    : /OPR\/|Opera/.test(ua) ? "Opera"
    : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Firefox\/|FxiOS/.test(ua) ? "Firefox"
    : /Chrome\/|CriOS/.test(ua) ? "Chrome"
    : /Safari\//.test(ua) ? "Safari" : "Other";
  const device = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "Tablet"
    : /Mobi|iPhone|iPod|Android/.test(ua) ? "Mobile" : "Desktop";
  return { device, browser, os };
}

const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|ecosia|brave|startpage)\./;
const SOCIAL = /(^|\.)(facebook|fb|instagram|twitter|x|t|linkedin|lnkd|youtube|youtu|tiktok|reddit|pinterest|whatsapp|wa|telegram|threads|snapchat)\.(com|co|me|in|be|net|org)$/;
const EMAIL = /(^|\.)(mail\.google|outlook|mail\.yahoo|proton)\./;

export type Channel = "Direct" | "Search" | "Social" | "Email" | "Campaign" | "Referral";

/** Google's "default channel group", reduced to what a small site needs. */
export function channelOf(v: Pick<View, "referrerHost" | "utmSource" | "utmMedium">): Channel {
  const medium = v.utmMedium?.toLowerCase() ?? "";
  if (medium === "email" || medium === "newsletter") return "Email";
  if (/social|whatsapp/.test(medium)) return "Social";
  if (v.utmSource) return /^(cpc|ppc|paid|ads?)$/.test(medium) ? "Campaign" : SOCIAL.test(`${v.utmSource.toLowerCase()}.com`) ? "Social" : "Campaign";
  const host = v.referrerHost?.toLowerCase();
  if (!host) return "Direct";
  if (EMAIL.test(host)) return "Email";
  if (SEARCH.test(host)) return "Search";
  if (SOCIAL.test(host)) return "Social";
  return "Referral";
}

/** "google.com", or the campaign source when the link was tagged. */
export const sourceOf = (v: Pick<View, "referrerHost" | "utmSource">) => v.utmSource?.toLowerCase() || v.referrerHost?.toLowerCase().replace(/^www\./, "") || "(direct)";

export type Session = { visitorId: string; start: Date; views: View[]; durationMs: number };

export function buildSessions(views: View[]): Session[] {
  const byVisitor = new Map<string, View[]>();
  for (const v of views) (byVisitor.get(v.visitorId) ?? byVisitor.set(v.visitorId, []).get(v.visitorId)!).push(v);
  const sessions: Session[] = [];
  for (const list of byVisitor.values()) {
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    let current: View[] = [];
    const close = () => {
      if (current.length === 0) return;
      const first = current[0]!, last = current[current.length - 1]!;
      // Time between first and last page, plus the time reported on the last one.
      sessions.push({ visitorId: first.visitorId, start: first.createdAt, views: current, durationMs: last.createdAt.getTime() - first.createdAt.getTime() + Math.min(last.durationMs ?? 0, SESSION_GAP_MS) });
      current = [];
    };
    for (const v of list) {
      const prev = current[current.length - 1];
      if (prev && v.createdAt.getTime() - prev.createdAt.getTime() > SESSION_GAP_MS) close();
      current.push(v);
    }
    close();
  }
  return sessions;
}

export type Row = { label: string; visitors: number; sessions: number; views: number; bounceRate: number; avgSeconds: number };

export function tally(sessions: Session[], keyOf: (s: Session) => string | null): Row[] {
  const groups = new Map<string, Session[]>();
  for (const s of sessions) {
    const k = keyOf(s);
    if (k == null || k === "") continue;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
  }
  return [...groups.entries()].map(([label, list]) => ({
    label,
    visitors: new Set(list.map((s) => s.visitorId)).size,
    sessions: list.length,
    views: list.reduce((n, s) => n + s.views.length, 0),
    bounceRate: list.filter((s) => s.views.length === 1).length / list.length,
    avgSeconds: list.reduce((n, s) => n + s.durationMs, 0) / list.length / 1000,
  })).sort((a, b) => b.sessions - a.sessions || a.label.localeCompare(b.label));
}

export type Totals = { visitors: number; sessions: number; views: number; bounceRate: number; avgSeconds: number; viewsPerSession: number };

export function totalsOf(sessions: Session[]): Totals {
  const views = sessions.reduce((n, s) => n + s.views.length, 0);
  return {
    visitors: new Set(sessions.map((s) => s.visitorId)).size,
    sessions: sessions.length,
    views,
    bounceRate: sessions.length ? sessions.filter((s) => s.views.length === 1).length / sessions.length : 0,
    avgSeconds: sessions.length ? sessions.reduce((n, s) => n + s.durationMs, 0) / sessions.length / 1000 : 0,
    viewsPerSession: sessions.length ? views / sessions.length : 0,
  };
}

export type PageRow = { path: string; views: number; visitors: number; avgSeconds: number; entrances: number; exits: number };

export function pagesOf(sessions: Session[]): PageRow[] {
  const pages = new Map<string, { views: number; visitors: Set<string>; ms: number; timed: number; entrances: number; exits: number }>();
  const at = (p: string) => pages.get(p) ?? pages.set(p, { views: 0, visitors: new Set(), ms: 0, timed: 0, entrances: 0, exits: 0 }).get(p)!;
  for (const s of sessions) {
    s.views.forEach((v, i) => {
      const p = at(v.path);
      p.views++; p.visitors.add(v.visitorId);
      // Time on a page: what the browser reported, else the gap to the next page.
      const next = s.views[i + 1];
      const ms = v.durationMs ?? (next ? next.createdAt.getTime() - v.createdAt.getTime() : null);
      if (ms != null) { p.ms += Math.min(ms, SESSION_GAP_MS); p.timed++; }
      if (i === 0) p.entrances++;
      if (i === s.views.length - 1) p.exits++;
    });
  }
  return [...pages.entries()].map(([path, p]) => ({ path, views: p.views, visitors: p.visitors.size, avgSeconds: p.timed ? p.ms / p.timed / 1000 : 0, entrances: p.entrances, exits: p.exits }))
    .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path));
}

const first = (s: Session) => s.views[0]!;

export function report(views: View[]) {
  const sessions = buildSessions(views);
  return {
    totals: totalsOf(sessions),
    channels: tally(sessions, (s) => channelOf(first(s))),
    sources: tally(sessions, (s) => sourceOf(first(s))),
    campaigns: tally(sessions, (s) => first(s).utmCampaign),
    landing: tally(sessions, (s) => first(s).path),
    countries: tally(sessions, (s) => first(s).country),
    cities: tally(sessions, (s) => (first(s).city ? `${first(s).city}${first(s).country ? `, ${first(s).country}` : ""}` : null)),
    devices: tally(sessions, (s) => first(s).device),
    browsers: tally(sessions, (s) => first(s).browser),
    systems: tally(sessions, (s) => first(s).os),
    languages: tally(sessions, (s) => first(s).language),
    pages: pagesOf(sessions),
    sessions,
  };
}

/** Visitors, sessions and views per calendar day in the given time zone. Days with no visits are zeros, not gaps. */
export function dailySeries(sessions: Session[], from: Date, to: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const days = new Map<string, { visitors: Set<string>; sessions: number; views: number }>();
  for (let t = from.getTime(); t <= to.getTime(); t += 86_400_000) days.set(fmt.format(new Date(t)), { visitors: new Set(), sessions: 0, views: 0 });
  days.set(fmt.format(to), days.get(fmt.format(to)) ?? { visitors: new Set(), sessions: 0, views: 0 });
  for (const s of sessions) {
    const d = days.get(fmt.format(s.start));
    if (!d) continue;
    d.visitors.add(s.visitorId); d.sessions++; d.views += s.views.length;
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({ day, visitors: d.visitors.size, sessions: d.sessions, views: d.views }));
}

/** Sessions by hour of day (0-23) in the given time zone. */
export function hourly(sessions: Session[], timeZone: string): number[] {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" });
  const out = Array.from({ length: 24 }, () => 0);
  for (const s of sessions) out[Number(fmt.format(s.start)) % 24]!++;
  return out;
}

/** Percent change from the earlier period. Null when there's nothing to compare with. */
export const change = (now: number, before: number): number | null => (before === 0 ? null : (now - before) / before);

/** Keeps a path useful and safe to store: no query string, ids folded, length capped. */
export function cleanPath(raw: string): string | null {
  let p: string;
  try { p = new URL(raw, "https://x").pathname; } catch { return null; }
  if (!p.startsWith("/") || /^\/(api|admin|_next)(\/|$)/.test(p)) return null;
  p = p.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22,}(?=\/|$)/gi, "/:id").replace(/\/c[a-z0-9]{20,}(?=\/|$)/g, "/:id");
  return (p.length > 1 ? p.replace(/\/+$/, "") : p).slice(0, 200);
}

export function cleanHost(referrer: string | null | undefined, ownHost: string): string | null {
  if (!referrer) return null;
  try {
    const h = new URL(referrer).hostname.toLowerCase().replace(/^www\./, "");
    return h && h !== ownHost.replace(/^www\./, "") && !h.endsWith(".vercel.app") ? h.slice(0, 100) : null;
  } catch { return null; }
}
