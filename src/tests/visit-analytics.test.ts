import { describe, expect, it } from "vitest";

import { buildSessions, change, channelOf, cleanHost, cleanPath, dailySeries, hourly, isBot, parseUserAgent, report, type View } from "@/lib/analytics/visits";

const at = (iso: string) => new Date(iso);
const view = (o: Partial<View> & { createdAt: Date }): View => ({
  visitorId: "a", path: "/", referrerHost: null, utmSource: null, utmMedium: null, utmCampaign: null,
  country: "US", city: "Philadelphia", device: "Desktop", browser: "Chrome", os: "macOS", language: "en", durationMs: null, ...o,
});

describe("sessions", () => {
  const views = [
    view({ createdAt: at("2026-12-01T10:00:00Z"), path: "/", referrerHost: "google.com" }),
    view({ createdAt: at("2026-12-01T10:05:00Z"), path: "/apply", durationMs: 60_000 }),
    view({ createdAt: at("2026-12-01T12:00:00Z"), path: "/pricing" }), // > 30 min later: new session
    view({ createdAt: at("2026-12-01T10:01:00Z"), visitorId: "b", path: "/join/worldwide", utmSource: "whatsapp", utmMedium: "social", utmCampaign: "dec", device: "Mobile", country: "KE", city: "Nairobi" }),
  ];
  it("splits a visitor's views on a 30-minute gap", () => {
    const s = buildSessions(views);
    expect(s).toHaveLength(3);
    expect(s.filter((x) => x.visitorId === "a").map((x) => x.views.length).sort()).toEqual([1, 2]);
  });
  it("totals visitors, sessions, views, bounce rate and duration", () => {
    const r = report(views);
    expect(r.totals).toMatchObject({ visitors: 2, sessions: 3, views: 4 });
    expect(r.totals.bounceRate).toBeCloseTo(2 / 3);
    // 5 min between pages + 60 s reported on the last one, averaged over 3 sessions.
    expect(r.totals.avgSeconds).toBeCloseTo(360 / 3);
  });
  it("attributes each session to where it started", () => {
    const r = report(views);
    expect(Object.fromEntries(r.channels.map((c) => [c.label, c.sessions]))).toEqual({ Search: 1, Direct: 1, Social: 1 });
    expect(r.campaigns).toEqual([expect.objectContaining({ label: "dec", sessions: 1 })]);
    expect(r.landing.map((l) => l.label).sort()).toEqual(["/", "/join/worldwide", "/pricing"]);
    expect(r.countries.find((c) => c.label === "KE")?.visitors).toBe(1);
    expect(r.devices.find((d) => d.label === "Mobile")?.sessions).toBe(1);
  });
  it("counts entrances, exits and time per page", () => {
    const pages = Object.fromEntries(report(views).pages.map((p) => [p.path, p]));
    expect(pages["/"]).toMatchObject({ views: 1, entrances: 1, exits: 0, avgSeconds: 300 });
    expect(pages["/apply"]).toMatchObject({ views: 1, entrances: 0, exits: 1, avgSeconds: 60 });
  });
  it("fills days with no visits and buckets hours in the chosen time zone", () => {
    const s = buildSessions(views);
    const days = dailySeries(s, at("2026-11-30T12:00:00Z"), at("2026-12-02T12:00:00Z"), "UTC");
    expect(days.map((d) => [d.day, d.sessions])).toEqual([["2026-11-30", 0], ["2026-12-01", 3], ["2026-12-02", 0]]);
    expect(hourly(s, "America/New_York")[5]).toBe(2); // 10:00 UTC = 5 am Eastern
  });
});

describe("classifying visits", () => {
  it("sorts traffic into channels", () => {
    const c = (o: Partial<View>) => channelOf({ referrerHost: null, utmSource: null, utmMedium: null, ...o });
    expect(c({})).toBe("Direct");
    expect(c({ referrerHost: "www.google.com" })).toBe("Search");
    expect(c({ referrerHost: "l.facebook.com" })).toBe("Social");
    expect(c({ referrerHost: "t.co" })).toBe("Social");
    expect(c({ referrerHost: "mail.google.com" })).toBe("Email");
    expect(c({ referrerHost: "someblog.org" })).toBe("Referral");
    expect(c({ utmSource: "partnerships", utmMedium: "email" })).toBe("Email");
    expect(c({ utmSource: "linkedin" })).toBe("Social");
    expect(c({ utmSource: "google", utmMedium: "cpc" })).toBe("Campaign");
  });
  it("reads device, browser and system from the browser string", () => {
    expect(parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toEqual({ device: "Mobile", browser: "Safari", os: "iOS" });
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0")).toEqual({ device: "Desktop", browser: "Edge", os: "Windows" });
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")).toEqual({ device: "Mobile", browser: "Chrome", os: "Android" });
  });
  it("leaves out bots and link previews", () => {
    expect(isBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(isBot("WhatsApp/2.23.20")).toBe(true);
    expect(isBot("")).toBe(true);
    expect(isBot("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")).toBe(false);
  });
  it("cleans paths and referrers before storing them", () => {
    expect(cleanPath("/join/worldwide/?utm_source=x#top")).toBe("/join/worldwide");
    expect(cleanPath("/trainer/tasks/b53ecb11-c3bf-471e-b519-8223726d1c35")).toBe("/trainer/tasks/:id");
    expect(cleanPath("/admin/trainers")).toBeNull();
    expect(cleanPath("/api/health")).toBeNull();
    expect(cleanHost("https://www.google.com/search?q=secret", "www.traivr.com")).toBe("google.com");
    expect(cleanHost("https://www.traivr.com/apply", "www.traivr.com")).toBeNull();
    expect(cleanHost("not a url", "traivr.com")).toBeNull();
  });
  it("reports change against the earlier period", () => {
    expect(change(150, 100)).toBeCloseTo(0.5);
    expect(change(5, 0)).toBeNull();
  });
});
