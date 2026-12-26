import { prisma } from "@/lib/db/prisma";
import { buildSessions, parseUserAgent, type View } from "@/lib/analytics/visits";
import { addDays, dashboard, daysBetween, isYmd, ymdIn, zonedDayStart, type DashboardReport, type Filters } from "@/lib/analytics/dashboard";
import { locationAlerts, type LocationAlert } from "@/lib/security/location";
import { TEST_ACCOUNT_WHERE } from "@/lib/utils/test-account";

/** Days and hours on the Analytics page are in the business's time zone, not the server's. */
export const REPORT_TIME_ZONE = "America/New_York";
const MAX_DAYS = 400;
const MAX_ROWS = 300_000;
const SIGNUP_PAGES = /^\/(apply|register|join)(\/|$)/;

const VIEW_FIELDS = {
  createdAt: true, visitorId: true, path: true, referrerHost: true, utmSource: true, utmMedium: true, utmCampaign: true,
  country: true, region: true, city: true, latitude: true, longitude: true, device: true, browser: true, os: true,
  language: true, screenWidth: true, signedIn: true, durationMs: true,
} as const;

export type Signup = {
  id: string; name: string; email: string; at: string; source: string | null; invited: boolean;
  country: string | null; city: string | null; device: string | null; browser: string | null; stage: string;
};
export type SignupSource = { label: string; signups: number; applied: number; approved: number };

export type Dashboard = DashboardReport & {
  from: string; to: string; today: string; days: number; compare: boolean; comparable: boolean; filters: Filters;
  countingSince: string | null; truncated: boolean;
  funnel: { label: string; count: number }[];
  signups: Signup[]; signupTotal: number; signupSources: SignupSource[];
};

/** Clamps a requested range to real calendar days: no future, no backwards ranges, at most 400 days. */
export function resolveRange(from: string | null | undefined, to: string | null | undefined, now = new Date()) {
  const today = ymdIn(now, REPORT_TIME_ZONE);
  let b = isYmd(to) && to <= today ? to : today;
  let a = isYmd(from) && from <= b ? from : addDays(b, -27);
  if (daysBetween(a, b) > MAX_DAYS) a = addDays(b, -(MAX_DAYS - 1));
  if (a > b) b = a;
  return { from: a, to: b, today, days: daysBetween(a, b) };
}

const STAGE: Record<string, string> = { DRAFT: "Application not finished", SUBMITTED: "Applied", UNDER_REVIEW: "Applied", ADDITIONAL_INFO_REQUIRED: "Asked for more info", SUSPENDED: "Suspended", APPROVED: "Approved", REJECTED: "Declined", WAITLISTED: "Waitlisted" };

export async function loadDashboard(input: { from?: string | null; to?: string | null; filters?: Filters; compare?: boolean }, now = new Date()): Promise<Dashboard> {
  const { from, to, today, days } = resolveRange(input.from, input.to, now);
  const filters = input.filters ?? {};
  const start = zonedDayStart(from, REPORT_TIME_ZONE);
  const end = zonedDayStart(addDays(to, 1), REPORT_TIME_ZONE);
  const previousTo = addDays(from, -1), previousFrom = addDays(from, -days);
  const previousStart = zonedDayStart(previousFrom, REPORT_TIME_ZONE);
  const realUsers = { deletedAt: null, NOT: TEST_ACCOUNT_WHERE };
  const inRange = { gte: start, lt: end };

  const [firstEver, rows, people, submitted, approved] = await Promise.all([
    prisma.pageView.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.pageView.findMany({ where: { createdAt: { gte: input.compare ? previousStart : start, lt: end } }, orderBy: { createdAt: "desc" }, take: MAX_ROWS, select: VIEW_FIELDS }),
    prisma.user.findMany({
      where: { ...realUsers, createdAt: inRange, roles: { some: { role: { key: "TRAINER" } } }, ...(filters.country ? { homeCountry: filters.country } : {}) },
      orderBy: { createdAt: "desc" }, take: 2000,
      select: {
        id: true, firstName: true, lastName: true, email: true, createdAt: true, signupSource: true, referredById: true, homeCountry: true, homeCity: true,
        application: { select: { status: true, submittedAt: true } },
        loginEvents: { orderBy: { createdAt: "asc" }, take: 1, select: { userAgent: true } },
      },
    }),
    prisma.application.count({ where: { submittedAt: inRange, user: realUsers } }),
    prisma.application.count({ where: { status: "APPROVED", decidedAt: inRange, user: realUsers } }),
  ]);
  const views = rows as View[];
  const current = views.filter((v) => v.createdAt >= start);
  // Only compare when the counter was already running for the whole earlier period.
  const comparable = Boolean(input.compare && firstEver && firstEver.createdAt <= previousStart);
  const report = dashboard({
    views: current, previousViews: comparable ? views.filter((v) => v.createdAt < start) : null,
    from, to, previousFrom, previousTo, filters, timeZone: REPORT_TIME_ZONE,
  });

  // The funnel counts everyone, whatever the page is filtered to: accounts can't be matched to anonymous visits.
  const everyone = buildSessions(current);
  const interested = new Set(current.filter((v) => SIGNUP_PAGES.test(v.path)).map((v) => v.visitorId)).size;

  const sources = new Map<string, SignupSource>();
  const signups: Signup[] = people.map((u) => {
    const ua = u.loginEvents[0]?.userAgent ? parseUserAgent(u.loginEvents[0].userAgent) : null;
    const label = u.signupSource ?? "(link not tagged)";
    const row = sources.get(label) ?? sources.set(label, { label, signups: 0, applied: 0, approved: 0 }).get(label)!;
    row.signups++;
    if (u.application?.submittedAt) row.applied++;
    if (u.application?.status === "APPROVED") row.approved++;
    return {
      id: u.id, name: `${u.firstName} ${u.lastName}`.trim(), email: u.email, at: u.createdAt.toISOString(), source: u.signupSource, invited: Boolean(u.referredById),
      country: u.homeCountry, city: u.homeCity, device: ua ? `${ua.device} · ${ua.os}` : null, browser: ua?.browser ?? null,
      stage: u.application ? STAGE[u.application.status] ?? u.application.status : "No application yet",
    };
  });

  return {
    ...report, from, to, today, days, compare: Boolean(input.compare), comparable, filters,
    countingSince: firstEver?.createdAt.toISOString() ?? null, truncated: rows.length >= MAX_ROWS,
    funnel: [
      { label: "Visitors", count: new Set(everyone.map((s) => s.visitorId)).size },
      { label: "Looked at a sign-up page", count: interested },
      { label: "Created a trainer account", count: people.length },
      { label: "Submitted an application", count: submitted },
      { label: "Approved", count: approved },
    ],
    signups: signups.slice(0, 50), signupTotal: signups.length,
    signupSources: [...sources.values()].sort((a, b) => b.signups - a.signups || a.label.localeCompare(b.label)),
  };
}

export type Realtime = {
  at: string; now: number; last30: number; views30: number;
  pages: { path: string; visitors: number }[]; countries: { code: string; visitors: number }[];
  perMinute: number[];
  active: { id: string; country: string | null; city: string | null; device: string; browser: string; path: string; secondsAgo: number; member: boolean }[];
};

/** Who is on the site right now: active in the last 5 minutes, with the last 30 for context. */
export async function loadRealtime(now = new Date()): Promise<Realtime> {
  const rows = await prisma.pageView.findMany({ where: { createdAt: { gte: new Date(now.getTime() - 30 * 60_000), lte: now } }, orderBy: { createdAt: "desc" }, take: 5000, select: VIEW_FIELDS });
  const age = (d: Date) => now.getTime() - d.getTime();
  const latest = new Map<string, (typeof rows)[number]>();
  for (const v of rows) if (!latest.has(v.visitorId)) latest.set(v.visitorId, v);
  const active = [...latest.values()].filter((v) => age(v.createdAt) <= 5 * 60_000);
  const count = (key: (v: (typeof rows)[number]) => string | null) => {
    const m = new Map<string, number>();
    for (const v of active) { const k = key(v); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const perMinute = Array.from({ length: 30 }, () => 0);
  for (const v of rows) { const i = 29 - Math.floor(age(v.createdAt) / 60_000); if (i >= 0 && i < 30) perMinute[i]!++; }
  return {
    at: now.toISOString(), now: active.length, last30: latest.size, views30: rows.length,
    pages: count((v) => v.path).slice(0, 5).map(([path, visitors]) => ({ path, visitors })),
    countries: count((v) => v.country).slice(0, 5).map(([code, visitors]) => ({ code, visitors })),
    perMinute,
    active: active.slice(0, 20).map((v) => ({ id: v.visitorId.slice(0, 8), country: v.country, city: v.city, device: v.device, browser: v.browser, path: v.path, secondsAgo: Math.round(age(v.createdAt) / 1000), member: v.signedIn })),
  };
}

export type LocationWatchRow = {
  userId: string; name: string; email: string;
  now: string; seenAt: Date; home: string | null; alerts: LocationAlert[];
};

/** Signed-in users whose latest location doesn't match what's on file, or looks masked. Real accounts only. */
export async function loadLocationWatch(): Promise<{ rows: LocationWatchRow[]; tracked: number; byCountry: [string, number][] }> {
  const latest = await prisma.locationSignal.findMany({
    where: { source: "IP_GEOLOCATION", user: { deletedAt: null, NOT: TEST_ACCOUNT_WHERE } },
    orderBy: { observedAt: "desc" },
    distinct: ["userId"],
    take: 2000,
    include: { user: { select: { id: true, firstName: true, lastName: true, email: true, homeCountry: true, trainerProfile: { select: { country: true } }, identityVerification: { select: { documentCountry: true, status: true } } } } },
  });
  const byCountry = new Map<string, number>();
  const rows: LocationWatchRow[] = [];
  for (const s of latest) {
    if (s.countryCode) byCountry.set(s.countryCode, (byCountry.get(s.countryCode) ?? 0) + 1);
    const alerts = locationAlerts({
      latest: s, homeCountry: s.user.homeCountry, declaredCountry: s.user.trainerProfile?.country ?? null,
      documentCountry: s.user.identityVerification?.status === "VERIFIED" ? s.user.identityVerification.documentCountry : null,
    });
    if (alerts.length === 0) continue;
    rows.push({
      userId: s.user.id, name: `${s.user.firstName} ${s.user.lastName}`, email: s.user.email,
      now: [s.city, s.countryCode].filter(Boolean).join(", "), seenAt: s.observedAt, home: s.user.homeCountry, alerts,
    });
  }
  return { rows, tracked: latest.length, byCountry: [...byCountry.entries()].sort((a, b) => b[1] - a[1]) };
}
