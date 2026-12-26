import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { cleanHost, cleanPath, isBot, parseUserAgent } from "@/lib/analytics/visits";
import { ADMIN_ROLES, type GlobalRole } from "@/lib/permissions/roles";
import { clientIpFromHeaders } from "@/lib/security/geolocation";
import { readEdgeLocation } from "@/lib/security/location";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { recordLocation } from "@/server/services/location-watch";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const done = () => new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
/** One decimal place is about 10 km: enough to put a dot on a world map, not enough to find a street. */
const coordinate = (v: string | null, max: number) => {
  const n = v == null || v === "" ? NaN : Number(v);
  return Number.isFinite(n) && Math.abs(n) <= max ? Math.round(n * 10) / 10 : null;
};
const tag = (v: string | null) => v?.toLowerCase().replace(/[^\w.+ -]/g, "").slice(0, 60) || null;

/**
 * POST /api/t: the site's own visit counter.
 *
 * One call when a page is shown, one when it's left (to report time on
 * page). No cookies and no stored IP address: a visitor is a hash of
 * today's date + IP + browser, keyed with a server secret, so the same
 * person can be counted once today and can't be recognised tomorrow.
 * Bots, staff, and browsers that send "do not track" are not counted.
 * For a signed-in user it also notes their coarse location (see
 * location-watch.ts), which is an account-security check, not analytics.
 */
export async function POST(request: Request) {
  const h = request.headers;
  const ua = h.get("user-agent") ?? "";
  if (isBot(ua)) return done();
  const ip = clientIpFromHeaders(h) ?? "unknown";
  if (!(await checkRateLimit({ bucket: "visit", id: ip, limit: 120, windowMs: 60_000 })).ok) return done();

  let body: Record<string, unknown>;
  try { body = JSON.parse((await request.text()).slice(0, 2000)); } catch { return done(); }
  const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : null;
  if (!id) return done();

  const day = new Date().toISOString().slice(0, 10);
  const visitorId = crypto.createHmac("sha256", process.env.AUTH_SECRET ?? "dev-secret").update(`${day}|${ip}|${ua}`).digest("hex").slice(0, 24);

  // Leaving a page: only the time spent on it.
  if (typeof body.d === "number") {
    const durationMs = Math.max(0, Math.min(Math.round(body.d), 30 * 60_000));
    await prisma.pageView.updateMany({ where: { id, visitorId }, data: { durationMs } }).catch(() => undefined);
    return done();
  }

  const path = typeof body.p === "string" ? cleanPath(body.p) : null;
  if (!path) return done();

  // Only signed-in browsers carry a session cookie; everyone else skips the lookup.
  const session = /authjs\.session-token|next-auth\.session-token/.test(h.get("cookie") ?? "") ? await auth().catch(() => null) : null;
  const roles = (session?.user?.roles ?? []) as GlobalRole[];
  if (session?.user?.id) {
    await recordLocation({ userId: session.user.id, headers: h, event: "visit", deviceTimezone: typeof body.tz === "string" ? body.tz : null });
  }
  // Staff looking at their own site aren't visitors, and "do not track" means don't count.
  if (roles.some((r) => ADMIN_ROLES.includes(r)) || h.get("sec-gpc") === "1" || h.get("dnt") === "1") return done();

  const edge = readEdgeLocation(h);
  const query = new URLSearchParams(typeof body.q === "string" ? body.q.slice(0, 500) : "");
  const host = h.get("host") ?? "";
  await prisma.pageView.create({
    data: {
      id, visitorId, path,
      referrerHost: cleanHost(typeof body.r === "string" ? body.r : null, host),
      utmSource: tag(query.get("utm_source")), utmMedium: tag(query.get("utm_medium")), utmCampaign: tag(query.get("utm_campaign")),
      country: edge.countryCode, region: edge.region, city: edge.city,
      latitude: coordinate(h.get("x-vercel-ip-latitude"), 90), longitude: coordinate(h.get("x-vercel-ip-longitude"), 180),
      ...parseUserAgent(ua),
      screenWidth: typeof body.w === "number" && body.w > 0 && body.w < 10_000 ? Math.round(body.w) : null,
      signedIn: Boolean(session?.user?.id),
      language: typeof body.l === "string" ? body.l.slice(0, 2).toLowerCase() || null : null,
    },
  }).catch(() => undefined); // a repeated id is a retry, not an error
  return done();
}
