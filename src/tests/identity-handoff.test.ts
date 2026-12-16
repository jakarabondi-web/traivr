import { beforeEach, describe, expect, it, vi } from "vitest";

import { HANDOFF_MINUTES, openHandoff, openReading, sealHandoff, sealReading } from "@/lib/identity/handoff";
import { documentKind } from "@/lib/identity/review/id-fields";

beforeEach(() => vi.stubEnv("AUTH_SECRET", "test-only-secret"));

describe("phone link", () => {
  const who = { userId: "u1", attempts: 1 };
  it("opens for its own account, until it runs out", () => {
    const token = sealHandoff(who);
    expect(token).toMatch(/^[\w-]+$/);
    expect(openHandoff(token)).toEqual(who);
    expect(openHandoff(token, Date.now() + HANDOFF_MINUTES * 60_000 + 1)).toBeNull();
  });
  it("can't be altered, made up, or swapped for the other kind of note", () => {
    const token = sealHandoff(who);
    const i = token.length >> 1;
    expect(openHandoff(token.slice(0, i) + (token[i] === "A" ? "B" : "A") + token.slice(i + 1))).toBeNull();
    expect(openHandoff("nonsense")).toBeNull();
    expect(openReading(token)).toBeNull();
    const reading = sealReading({ userId: "u1", photo: "x", country: null, number: null, expires: null, noExpiry: false, kind: null });
    expect(openHandoff(reading)).toBeNull();
  });
});

describe("documentKind", () => {
  it.each([
    ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<", true, "PASSPORT"],
    ["REPUBLIC OF KENYA\nDRIVING LICENCE", true, "DRIVERS_LICENCE"],
    ["PENNSYLVANIA USA DRIVER'S LICENSE", true, "DRIVERS_LICENCE"],
    ["UNITED STATES OF AMERICA PERMANENT RESIDENT", true, "RESIDENCE_PERMIT"],
    ["JAMHURI YA KENYA", true, "NATIONAL_ID"],
    ["a wall", false, null],
  ])("%s", (text, number, kind) => expect(documentKind(text, number)).toBe(kind));
});
