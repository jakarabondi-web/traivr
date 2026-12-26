import { describe, expect, it } from "vitest";

import { clockMismatch, countryName, isDatacenterAsn, locationAlerts, offsetMinutes, readEdgeLocation, sameCountry } from "@/lib/security/location";

const at = new Date("2026-12-26T12:00:00Z");
const seen = (o: Partial<Parameters<typeof locationAlerts>[0]["latest"] & object> = {}) => ({ countryCode: "US", city: "Philadelphia", isVpn: false, isProxy: false, isDatacenter: false, clockMismatch: false, observedAt: at, ...o });

describe("reading the request's location", () => {
  it("decodes the platform's headers", () => {
    const h = new Headers({ "x-vercel-ip-country": "ke", "x-vercel-ip-country-region": "30", "x-vercel-ip-city": "Nairobi%20West", "x-vercel-ip-timezone": "Africa/Nairobi", "x-vercel-ip-as-number": "33771" });
    expect(readEdgeLocation(h)).toEqual({ countryCode: "KE", region: "30", city: "Nairobi West", timezone: "Africa/Nairobi", asn: "AS33771" });
  });
  it("is all null when the headers aren't there", () => {
    expect(readEdgeLocation(new Headers())).toEqual({ countryCode: null, region: null, city: null, timezone: null, asn: null });
  });
});

describe("VPN signals", () => {
  it("knows hosting networks from home ones", () => {
    expect(isDatacenterAsn("AS9009")).toBe(true);
    expect(isDatacenterAsn("as14061")).toBe(true);
    expect(isDatacenterAsn("AS7922")).toBe(false); // Comcast
    expect(isDatacenterAsn(null)).toBe(false);
  });
  it("computes time zone offsets, including half hours", () => {
    expect(offsetMinutes("Africa/Nairobi", at)).toBe(180);
    expect(offsetMinutes("America/New_York", at)).toBe(-300);
    expect(offsetMinutes("Asia/Kolkata", at)).toBe(330);
    expect(offsetMinutes("Not/AZone", at)).toBeNull();
  });
  it("flags a device clock far from the connection's location", () => {
    expect(clockMismatch("America/New_York", "Africa/Nairobi", at)).toBe(true);
    expect(clockMismatch("America/New_York", "America/Chicago", at)).toBe(false); // neighbours, 1 hour
    expect(clockMismatch("Europe/London", "Africa/Lagos", at)).toBe(false);
    expect(clockMismatch("America/New_York", null, at)).toBe(false);
  });
});

describe("country names", () => {
  it("matches typed names to codes", () => {
    expect(countryName("KE")).toBe("Kenya");
    expect(sameCountry("United States", "US")).toBe(true);
    expect(sameCountry("United Kingdom", "GB")).toBe(true);
    expect(sameCountry("Kenya", "US")).toBe(false);
    expect(sameCountry("Côte d'Ivoire", "CI")).toBe(true);
  });
});

describe("location alerts", () => {
  const base = { homeCountry: "US", declaredCountry: "United States", documentCountry: "US" };
  it("is quiet when everything lines up", () => {
    expect(locationAlerts({ latest: seen(), ...base })).toEqual([]);
    expect(locationAlerts({ latest: null, ...base })).toEqual([]);
  });
  it("says when they're somewhere other than sign-up, profile and ID", () => {
    const keys = locationAlerts({ latest: seen({ countryCode: "KE", city: "Nairobi" }), ...base }).map((a) => a.key);
    expect(keys).toEqual(["away_from_signup", "not_declared_country", "not_document_country"]);
  });
  it("says why a VPN is suspected", () => {
    const [a] = locationAlerts({ latest: seen({ isDatacenter: true, clockMismatch: true }), ...base });
    expect(a?.key).toBe("vpn");
    expect(a?.detail).toContain("hosting network");
    expect(a?.detail).toContain("device clock");
  });
  it("doesn't guess when nothing is on file", () => {
    expect(locationAlerts({ latest: seen({ countryCode: "KE" }), homeCountry: null, declaredCountry: null, documentCountry: null })).toEqual([]);
  });
});
