import { describe, expect, it } from "vitest";

import { concerns, numberAppears, triageOf, type Precheck } from "@/lib/identity/review/triage";

const good: Precheck = {
  face: "alike", distance: 0.3, documentRotation: 0, documentFaces: 1, selfieFaces: 1, documentIssue: null, selfieIssue: null,
  name: "match", missingNames: [], numberSeen: true, expirySeen: true, noExpiry: false, sentAnyway: false, live: true,
};

describe("triage", () => {
  it("calls a submission ready only when nothing at all is off", () => {
    expect(triageOf(good, false)).toBe("READY");
    const flaws: Partial<Precheck>[] = [
      { face: "unclear" }, { face: "different" }, { face: "unavailable" }, { selfieFaces: 2 }, { name: "partial" }, { name: "none" },
      { name: "unreadable" }, { numberSeen: false }, { expirySeen: false }, { documentIssue: "looks blurry" }, { selfieIssue: "is very dark" }, { sentAnyway: true }, { live: false }, { live: null }, { idUploaded: true }, { backMissing: true }, { countryMissing: true }, { expired: true },
    ];
    for (const flaw of flaws) {
      expect(triageOf({ ...good, ...flaw }, false), JSON.stringify(flaw)).toBe("LOOK");
      expect(concerns({ ...good, ...flaw }).length).toBeGreaterThan(0);
    }
  });
  it("never brands someone a problem on a face result alone", () => {
    expect(triageOf({ ...good, face: "different" }, false)).toBe("LOOK");
  });
  it("puts a reused ID first, however good it looks", () => {
    expect(triageOf(good, true)).toBe("PROBLEM");
  });
  it("accepts an ID that has no expiry date", () => {
    expect(triageOf({ ...good, noExpiry: true, expirySeen: false }, false)).toBe("READY");
  });
});

describe("numberAppears", () => {
  it("allows for spacing and characters a reader mixes up", () => {
    expect(numberAppears("23456789", "ID NUMBER: 2345 67B9")).toBe(true);
    expect(numberAppears("AO123456", "No. A0I23456")).toBe(true);
  });
  it("rejects a different or too-short number", () => {
    expect(numberAppears("23456780", "ID NUMBER 23456789")).toBe(false);
    expect(numberAppears("12", "12")).toBe(false);
  });
});
