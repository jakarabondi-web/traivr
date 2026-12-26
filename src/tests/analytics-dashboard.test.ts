import { describe, expect, it } from "vitest";

import { addDays, applyFilters, breakdownCsv, cityPoints, dashboard, daysBetween, dimOf, grainFor, heatmap, parseFilters, presetRange, screenBucket, series, toCsv, zonedDayStart } from "@/lib/analytics/dashboard";
import { buildSessions, type View } from "@/lib/analytics/visits";

const NY = "America/New_York";
let n = 0;
const view = (at: string, over: Partial<View> = {}): View => ({
  createdAt: new Date(at), visitorId: `v${++n}`, path: "/", referrerHost: null, utmSource: null, utmMedium: null, utmCampaign: null,
  country: "US", region: "NJ", city: "Newark", latitude: 40.7, longitude: -74.2, device: "Desktop", browser: "Chrome", os: "Windows",
  language: "en", screenWidth: 1280, signedIn: false, durationMs: 20_000, ...over,
});

describe("dates", () => {
  it("finds midnight in the business time zone, in winter and in summer", () => {
    expect(zonedDayStart("2026-12-26", NY).toISOString()).toBe("2026-12-26T05:00:00.000Z");
    expect(zonedDayStart("2026-07-04", NY).toISOString()).toBe("2026-07-04T04:00:00.000Z");
  });
  it("handles the day the clocks change", () => {
    expect(zonedDayStart("2026-03-08", NY).toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(zonedDayStart("2026-03-09", NY).toISOString()).toBe("2026-03-09T04:00:00.000Z");
  });
  it("counts days inclusively and steps across months", () => {
    expect(daysBetween("2026-12-01", "2026-12-28")).toBe(28);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("turns presets into ranges ending today", () => {
    expect(presetRange("today", "2026-12-26")).toEqual(["2026-12-26", "2026-12-26"]);
    expect(presetRange("yesterday", "2026-12-26")).toEqual(["2026-12-25", "2026-12-25"]);
    expect(presetRange("7d", "2026-12-26")).toEqual(["2026-12-20", "2026-12-26"]);
    expect(daysBetween(...presetRange("28d", "2026-12-26"))).toBe(28);
    expect(daysBetween(...presetRange("12m", "2026-12-26"))).toBe(365);
  });
  it("picks hours for a day, days for a month, months for a year", () => {
    expect(grainFor(1)).toBe("hour");
    expect(grainFor(28)).toBe("day");
    expect(grainFor(365)).toBe("month");
  });
});

describe("filters", () => {
  const sessions = buildSessions([
    view("2026-12-20T15:00:00Z", { visitorId: "a", country: "KE", city: "Nairobi", device: "Mobile", referrerHost: "google.com" }),
    view("2026-12-20T15:02:00Z", { visitorId: "a", country: "KE", city: "Nairobi", device: "Mobile", path: "/apply" }),
    view("2026-12-20T16:00:00Z", { visitorId: "b", signedIn: true }),
    view("2026-12-21T16:00:00Z", { visitorId: "c", country: "GB", city: null, screenWidth: 390 }),
  ]);
  it("reads each breakdown from the first page of a visit", () => {
    const ke = sessions.find((s) => s.visitorId === "a")!;
    expect(dimOf(ke, "country")).toBe("KE");
    expect(dimOf(ke, "city")).toBe("Nairobi, KE");
    expect(dimOf(ke, "channel")).toBe("Search");
    expect(dimOf(ke, "entry")).toBe("/");
    expect(dimOf(ke, "exit")).toBe("/apply");
    expect(dimOf(sessions.find((s) => s.visitorId === "b")!, "audience")).toBe("Signed-in members");
    expect(dimOf(sessions.find((s) => s.visitorId === "c")!, "city")).toBeNull();
  });
  it("narrows to visits matching every filter", () => {
    expect(applyFilters(sessions, {})).toHaveLength(3);
    expect(applyFilters(sessions, { country: "KE" })).toHaveLength(1);
    expect(applyFilters(sessions, { country: "KE", device: "Desktop" })).toHaveLength(0);
    expect(applyFilters(sessions, { page: "/apply" }).map((s) => s.visitorId)).toEqual(["a"]);
  });
  it("reads filters from the address and ignores anything else", () => {
    expect(parseFilters(new URLSearchParams("f.country=KE&f.device=Mobile&f.nonsense=1&country=US"))).toEqual({ country: "KE", device: "Mobile" });
  });
  it("names screen sizes", () => {
    expect(screenBucket(390)).toMatch(/small phone/);
    expect(screenBucket(1280)).toMatch(/laptop/);
    expect(screenBucket(null)).toBe("Unknown");
  });
});

describe("chart, heatmap and map", () => {
  const sessions = buildSessions([
    view("2026-12-21T15:00:00Z", { visitorId: "a" }), // Mon 10am New York
    view("2026-12-21T15:30:00Z", { visitorId: "b" }),
    view("2026-12-23T02:00:00Z", { visitorId: "c", city: "Nairobi", country: "KE", latitude: -1.3, longitude: 36.8 }), // Tue 9pm New York
  ]);
  it("gives one point per day, zeros included", () => {
    const s = series(sessions, "2026-12-20", "2026-12-23", NY);
    expect(s.map((p) => p.label)).toEqual(["Dec 20", "Dec 21", "Dec 22", "Dec 23"]);
    expect(s.map((p) => p.sessions)).toEqual([0, 2, 1, 0]);
  });
  it("gives 24 points for a single day", () => {
    const s = series(sessions, "2026-12-21", "2026-12-21", NY);
    expect(s).toHaveLength(24);
    expect(s[10]).toMatchObject({ label: "10am", sessions: 2 });
  });
  it("groups a year by month", () => {
    const s = series(sessions, "2025-12-27", "2026-12-26", NY);
    expect(s).toHaveLength(13);
    expect(s.at(-1)).toMatchObject({ label: "Dec 26", sessions: 3 });
  });
  it("puts visits on the right weekday and hour in the business time zone", () => {
    const grid = heatmap(sessions, NY);
    expect(grid[0]![10]).toBe(2); // Monday 10am
    expect(grid[1]![21]).toBe(1); // Tuesday 9pm, although it was already Wednesday in UTC
    expect(grid.flat().reduce((a, b) => a + b, 0)).toBe(3);
  });
  it("makes one dot per city and skips places with no position", () => {
    const more = buildSessions([view("2026-12-21T15:00:00Z", { latitude: null, longitude: null, city: "Nowhere" }), view("2026-12-21T15:00:00Z"), view("2026-12-21T15:00:00Z")]);
    const dots = cityPoints(more);
    expect(dots).toHaveLength(1);
    expect(dots[0]).toMatchObject({ city: "Newark", country: "US", visitors: 2, lat: 40.7 });
  });
});

describe("the whole report", () => {
  const now = [view("2026-12-21T15:00:00Z", { visitorId: "a", country: "KE" }), view("2026-12-22T15:00:00Z", { visitorId: "b" })];
  const before = [view("2026-12-14T15:00:00Z", { visitorId: "z" })];
  const base = { views: now, from: "2026-12-20", to: "2026-12-26", previousFrom: "2026-12-13", previousTo: "2026-12-19", timeZone: NY };
  it("compares with the period before and lines the two charts up", () => {
    const r = dashboard({ ...base, previousViews: before, filters: {} });
    expect(r.totals.visitors).toBe(2);
    expect(r.previous?.visitors).toBe(1);
    expect(r.series).toHaveLength(7);
    expect(r.previousSeries).toHaveLength(7);
    expect(r.by.country.map((c) => c.label).sort()).toEqual(["KE", "US"]);
    expect(r.log[0]).toMatchObject({ country: "US", pages: 1 });
  });
  it("applies filters to both periods, and leaves the comparison out when asked", () => {
    const r = dashboard({ ...base, previousViews: before, filters: { country: "KE" } });
    expect(r.totals.visitors).toBe(1);
    expect(r.previous?.visitors).toBe(0);
    expect(dashboard({ ...base, previousViews: null, filters: {} }).previousSeries).toBeNull();
  });
});

describe("CSV", () => {
  it("quotes commas and stops spreadsheet formulas", () => {
    expect(toCsv(["A", "B"], [["x,y", 2], ["=SUM(A1)", 3], ['say "hi"', 4]])).toBe('A,B\n"x,y",2\n\'=SUM(A1),3\n"say ""hi""",4\n');
  });
  it("writes a breakdown with rounded figures", () => {
    expect(breakdownCsv("Country", [{ label: "KE", visitors: 3, sessions: 4, views: 9, bounceRate: 0.255, avgSeconds: 61.4 }])).toBe("Country,Visitors,Visits,Page views,Bounce rate %,Avg. visit seconds\nKE,3,4,9,26,61\n");
  });
});
