import { describe, expect, it } from "vitest";

import { findIssuingCountry } from "@/lib/identity/review/countries";
import { documentNumberHash } from "@/lib/identity/review/document-hash";
import { findDates, matchName, mrzCheckDigit, readPassportZone, suggestDocumentNumber, suggestExpiry } from "@/lib/identity/review/document-text";
import { faceAdvice, photoQuality, uprightScore } from "@/lib/identity/review/face-score";

process.env.AUTH_SECRET ??= "test-only-secret";

// The specimen passport from ICAO Doc 9303.
const MRZ = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10";

describe("matchName", () => {
  it("accepts extra names, different order and accents", () => {
    expect(matchName("José Kamau", "KAMAU  JOSE MWANGI").result).toBe("match");
  });
  it("forgives a misread letter in a long name but not a short one", () => {
    expect(matchName("Otieno", "OT1ENO OTLENO").result).toBe("match");
    expect(matchName("Ann", "ANY").result).toBe("none");
  });
  it("names what is missing", () => {
    expect(matchName("Maya Okafor", "MAYA JOHNSON")).toEqual({ result: "partial", missing: ["OKAFOR"] });
  });
  it("doesn't match unrelated text", () => {
    expect(matchName("Maya Okafor", "REPUBLIC OF KENYA").result).toBe("none");
  });
});

describe("dates and numbers", () => {
  it("reads common formats and ignores impossible dates", () => {
    expect(findDates("07.11.1986 / 14 MAR 2031 / 2029-02-01 / 45.13.2020")).toEqual(["1986-11-07", "2029-02-01", "2031-03-14"]);
  });
  it("only offers an expiry that is labelled as one", () => {
    expect(suggestExpiry("DATE OF BIRTH 07.11.1986\nDATE OF EXPIRY\n14.03.2031", null)).toBe("2031-03-14");
    expect(suggestExpiry("DATE OF ISSUE 14.03.2021", null)).toBeNull();
  });
  it("only offers a number that is labelled as one", () => {
    expect(suggestDocumentNumber("ID NUMBER: 23456789", null)).toBe("23456789");
    expect(suggestDocumentNumber("SERIAL 23456789", null)).toBeNull();
  });
});

describe("issuing country", () => {
  it("reads the country, but won't guess between two", () => {
    expect(findIssuingCountry("JAMHURI YA KENYA\nREPUBLIC OF KENYA")).toBe("KE");
    expect(findIssuingCountry("FEDERAL REPUBLIC OF NIGERIA")).toBe("NG");
    expect(findIssuingCountry("REPUBLIC OF KENYA\nPLACE OF BIRTH: UGANDA")).toBeNull();
    expect(findIssuingCountry("KENYATTA AVENUE")).toBeNull();
  });
});

describe("passport strip", () => {
  it("computes ICAO check digits", () => {
    expect(mrzCheckDigit("L898902C3")).toBe(6);
    expect(mrzCheckDigit("740812")).toBe(2);
  });
  it("reads the specimen", () => {
    expect(readPassportZone(MRZ, new Date("2026-01-01"))).toEqual({ documentNumber: "L898902C3", expires: "2012-04-15", names: "ERIKSSON ANNA MARIA" });
  });
  it("returns nothing when a digit was misread", () => {
    expect(readPassportZone(MRZ.replace("L898902C3", "L898902C8"))).toBeNull();
  });
});

describe("document hash", () => {
  it("ignores formatting, separates countries, and hides the number", () => {
    const a = documentNumberHash("KE", "a-123 456");
    expect(documentNumberHash("ke", "A123456")).toBe(a);
    expect(documentNumberHash("UG", "A123456")).not.toBe(a);
    expect(a).not.toContain("123456");
  });
});

describe("uprightScore", () => {
  it("prefers the upright face even when the flipped one is more confident", () => {
    const eyes = [{ x: 0, y: 0 }, { x: 100, y: 0 }] as const;
    const upright = uprightScore(0.806, ...eyes, { x: 50, y: 107 });
    const flipped = uprightScore(0.838, ...eyes, { x: 50, y: 56 });
    expect(upright).toBeGreaterThan(flipped);
  });
});

describe("face and photo advice", () => {
  it("keeps a band where the answer is unclear", () => {
    expect([0.35, 0.55, 0.8].map(faceAdvice)).toEqual(["alike", "unclear", "different"]);
  });
  it("flags flat and dark photos, passes a sharp one", () => {
    const flat = new Uint8Array(10_000).fill(20);
    expect(photoQuality(flat, 100, 100)).toEqual({ blurry: true, dark: true, bright: false });
    const sharp = Uint8Array.from({ length: 10_000 }, (_, i) => ((i % 100) + Math.floor(i / 100)) % 4 < 2 ? 60 : 190);
    expect(photoQuality(sharp, 100, 100)).toEqual({ blurry: false, dark: false, bright: false });
  });
});
