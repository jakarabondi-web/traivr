import { describe, expect, it } from "vitest";

import { datesIn, issuerOf, readFields, readStrip } from "@/lib/identity/review/id-fields";
import { minAreaBox, type PrintedLine } from "@/lib/identity/review/printed-lines";

/** A card from [text, left, top] rows; print is 20 high and 11 wide per letter. */
const card = (...rows: Array<[string, number, number]>): PrintedLine[] =>
  rows.map(([text, left, top]) => {
    const w = text.length * 11;
    return { text, confidence: 0.98, x: left + w / 2, y: top, w, h: 20, box: { cx: left + w / 2, cy: top, w, h: 20, angle: 0 } };
  });
const now = new Date("2026-12-15");

describe("readFields", () => {
  it("reads an earlier Kenyan ID: not the serial number, and knows it has no expiry", () => {
    const f = readFields(card(["JAMHURI YA KENYA", 0, 0], ["REPUBLIC OF KENYA", 500, 0], ["SERIAL NUMBER: 238491023", 0, 40], ["ID NUMBER: 27384910", 500, 40], ["DATE OF BIRTH", 300, 100], ["11. 07. 1986", 300, 125], ["DATE OF ISSUE", 300, 180], ["14. 03. 2009", 300, 205]), now);
    expect(f).toMatchObject({ country: "KE", number: "27384910", expires: null, noExpiry: true });
  });
  it("reads values printed under their labels", () => {
    const f = readFields(card(["REPUBLIC OF KENYA", 0, 0], ["NAMBA YA KITAMBULISHO / ID NUMBER", 0, 100], ["27384910", 0, 125], ["TAREHE YA KUISHA / DATE OF EXPIRY", 600, 100], ["03.01.2031", 600, 125]), now);
    expect(f).toMatchObject({ number: "27384910", expires: "2031-01-03", noExpiry: false });
  });
  it("reads a US licence: spaced number, month first", () => {
    const f = readFields(card(["PENNSYLVANIA", 0, 0], ["DRIVER'S LICENSE", 300, 0], ["4d DLN: 16 655 764", 0, 50], ["3 DOB: 01/18/1979", 0, 90], ["4b EXP: 05/04/2030", 400, 90], ["4a ISS: 10/30/2024", 400, 130]), now);
    expect(f).toMatchObject({ country: "US", number: "16655764", expires: "2030-05-04" });
  });
  it("copes with a worn licence label, and keeps numbers that start with D", () => {
    const number = (line: string) => readFields(card(["NEW JERSEY", 0, 0], ["DRIVER'S LICENSE", 300, 0], [line, 0, 50]), now).number;
    expect(number("4d D H6932 51149 18951")).toBe("H69325114918951");
    expect(number("4dDLH6932 51149 18951")).toBe("H69325114918951");
    expect(number("dDLN.16 655 764")).toBe("16655764");
    expect(number("4d D1234567")).toBe("D1234567");
    expect(number("4d DL D1234567")).toBe("D1234567");
  });
  it("reads numbered fields on a UK licence", () => {
    const f = readFields(card(["DRIVING LICENCE", 0, 0], ["4a. 19.01.2021 4c. DVLA", 0, 50], ["4b. 18.01.2031", 0, 90], ["5. MORGA753116SM9IJ", 0, 130]), now);
    expect(f).toMatchObject({ country: "GB", number: "MORGA753116SM9IJ", expires: "2031-01-18" });
  });
  it("finds the expiry without a label only when the dates themselves prove it", () => {
    expect(readFields(card(["01-01-1980", 0, 0], ["16-06-2004", 0, 50], ["15-06-2014", 0, 90]), now).expires).toBe("2014-06-15");
    expect(readFields(card(["01-01-1980", 0, 0], ["20-09-2031", 0, 50]), now).expires).toBe("2031-09-20");
    expect(readFields(card(["01-01-1980", 0, 0], ["16-06-2004", 0, 50]), now).expires).toBeNull();
  });
  it("offers a choice instead of guessing between two unlabelled numbers", () => {
    const f = readFields(card(["200000907", 0, 0], ["105101999Q", 0, 60]), now);
    expect(f.number).toBeNull();
    expect(f.numberChoices).toEqual(["200000907", "105101999Q"]);
  });
  it("takes the issuer, not a birthplace", () => {
    expect(issuerOf(card(["UNITED STATES OF AMERICA", 0, 0], ["Country of Birth", 0, 40], ["Kenya", 0, 60]))).toBe("US");
    expect(issuerOf(card(["REPUBLIC OF ALBAN", 0, 0]))).toBe("AL");
  });
});

describe("machine-readable strips", () => {
  // The worked examples published in ICAO 9303.
  it("reads a passport", () => {
    expect(readStrip(card(["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", 0, 0], ["L898902C36UTO7408122F1204159ZE184226B<<<<<10", 0, 40]))).toMatchObject({ number: "L898902C3", expires: "2012-04-15", names: "ERIKSSON ANNA MARIA" });
  });
  it("reads a three-line card", () => {
    expect(readStrip(card(["I<UTOD231458907<<<<<<<<<<<<<<<", 0, 0], ["7408122F1204159UTO<<<<<<<<<<<6", 0, 40], ["ERIKSSON<<ANNA<MARIA<<<<<<<<<<", 0, 80]))).toMatchObject({ number: "D23145890", expires: "2012-04-15" });
  });
  it("rejects a strip whose check digits disagree", () => {
    expect(readStrip(card(["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", 0, 0], ["L898902C46UTO7408122F1204159ZE184226B<<<<<10", 0, 40]))).toBeNull();
  });
});

describe("datesIn", () => {
  it("follows the card's own order and two-digit years", () => {
    expect(datesIn("05/04/2030", true)).toEqual(["2030-05-04"]);
    expect(datesIn("05/04/2030", false)).toEqual(["2030-04-05"]);
    expect(datesIn("08/22/31", true)).toEqual(["2031-08-22"]);
    expect(datesIn("14 SEP 2029", false)).toEqual(["2029-09-14"]);
  });
});

it("finds the tilt of a line of print", () => {
  const a = 0.3;
  const corners = [[0, 0], [100, 0], [100, 20], [0, 20]].map(([x, y]) => [x! * Math.cos(a) - y! * Math.sin(a), x! * Math.sin(a) + y! * Math.cos(a)] as [number, number]);
  const box = minAreaBox(corners);
  expect(box.w).toBeCloseTo(100);
  expect(box.h).toBeCloseTo(20);
  expect(box.angle).toBeCloseTo(a);
});
