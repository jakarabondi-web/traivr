import { prisma } from "@/lib/db/prisma";
import { change, dailySeries, hourly, report, totalsOf, buildSessions, type View } from "@/lib/analytics/visits";
import { locationAlerts, type LocationAlert } from "@/lib/security/location";
import { TEST_ACCOUNT_WHERE } from "@/lib/utils/test-account";

const DAY = 86_400_000;
/** Days and hours on the Analytics page are in the business's time zone, not the server's. */
export const REPORT_TIME_ZONE = "America/New_York";
export const RANGES = [1, 7, 28, 90] as const;
export type RangeDays = (typeof RANGES)[number];

const SIGNUP_PAGES = /^\/(apply|register|join)(\/|$)/;

export async function loadVisitReport(days: RangeDays, now = new Date()) {
  const from = new Date(now.getTime() - days * DAY);
  const before = new Date(from.getTime() - days * DAY);
  const realUsers = { deletedAt: null, NOT: TEST_ACCOUNT_WHERE };

  const [rows, firstEver, signups, submitted, approved] = await Promise.all([
    prisma.pageView.findMany({ where: { createdAt: { gte: before, lte: now } }, orderBy: { createdAt: "desc" }, take: 250_000 }),
    prisma.pageView.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.user.count({ where: { ...realUsers, createdAt: { gte: from }, roles: { some: { role: { key: "TRAINER" } } } } }),
    prisma.application.count({ where: { submittedAt: { gte: from }, user: realUsers } }),
    prisma.application.count({ where: { status: "APPROVED", decidedAt: { gte: from }, user: realUsers } }),
  ]);
  const views = rows as View[];
  const current = views.filter((v) => v.createdAt >= from);
  const earlier = views.filter((v) => v.createdAt < from);

  const r = report(current);
  const prev = totalsOf(buildSessions(earlier));
  // Only compare when the counter was already running for the whole earlier period.
  const comparable = Boolean(firstEver && firstEver.createdAt <= before);
  const delta = (a: number, b: number) => (comparable ? change(a, b) : null);

  const live = current.filter((v) => now.getTime() - v.createdAt.getTime() <= 30 * 60_000);
  const livePages = new Map<string, number>();
  for (const v of live) livePages.set(v.path, (livePages.get(v.path) ?? 0) + 1);

  const interested = new Set(current.filter((v) => SIGNUP_PAGES.test(v.path)).map((v) => v.visitorId)).size;

  return {
    days, from, now, firstEver: firstEver?.createdAt ?? null, comparable,
    ...r,
    deltas: {
      visitors: delta(r.totals.visitors, prev.visitors), sessions: delta(r.totals.sessions, prev.sessions), views: delta(r.totals.views, prev.views),
      bounceRate: delta(r.totals.bounceRate, prev.bounceRate), avgSeconds: delta(r.totals.avgSeconds, prev.avgSeconds), viewsPerSession: delta(r.totals.viewsPerSession, prev.viewsPerSession),
    },
    daily: dailySeries(r.sessions, from, now, REPORT_TIME_ZONE),
    hours: hourly(r.sessions, REPORT_TIME_ZONE),
    realtime: {
      activeNow: new Set(live.filter((v) => now.getTime() - v.createdAt.getTime() <= 5 * 60_000).map((v) => v.visitorId)).size,
      visitors30: new Set(live.map((v) => v.visitorId)).size,
      views30: live.length,
      pages: [...livePages.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    },
    funnel: [
      { label: "Visitors", count: r.totals.visitors },
      { label: "Looked at a sign-up page", count: interested },
      { label: "Created a trainer account", count: signups },
      { label: "Submitted an application", count: submitted },
      { label: "Approved", count: approved },
    ],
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
