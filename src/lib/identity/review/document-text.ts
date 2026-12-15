/**
 * Reading an ID's text for the reviewer: does the name match, when does it
 * expire, what is its number. Pure functions over OCR output, which is noisy,
 * so every result is a suggestion for a person to confirm.
 */

export type NameMatch = "match" | "partial" | "none";

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z\s'-]/g, " ");

const words = (s: string) => fold(s).replace(/['-]/g, "").split(/\s+/).filter((w) => w.length > 1);

export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}

/** Every part of the account name should appear on the ID; extra names on the ID are normal. */
export function matchName(accountName: string, documentText: string): { result: NameMatch; missing: string[] } {
  const wanted = words(accountName);
  const found = words(documentText);
  // Readers sometimes run two names together.
  const joined = found.join("");
  const missing = wanted.filter((w) => {
    // One misread letter is OCR; on a short name it could be a different name.
    const slack = w.length >= 7 ? 2 : w.length >= 5 ? 1 : 0;
    return !(w.length >= 4 && joined.includes(w)) && !found.some((f) => editDistance(w, f) <= slack);
  });
  if (wanted.length === 0 || missing.length === wanted.length) return { result: "none", missing };
  return { result: missing.length === 0 ? "match" : "partial", missing };
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function iso(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2100 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** All dates printed on the ID, as yyyy-mm-dd, sorted. Day comes first, as on most IDs outside the US. */
export function findDates(text: string): string[] {
  const out = new Set<string>();
  const add = (v: string | null) => v && out.add(v);
  const t = text.toUpperCase();
  for (const m of t.matchAll(/\b(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4})\b/g)) {
    const [a, b, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    add(iso(y, b, a) ?? iso(y, a, b));
  }
  for (const m of t.matchAll(/\b(\d{4})[./-](\d{2})[./-](\d{2})\b/g)) add(iso(Number(m[1]), Number(m[2]), Number(m[3])));
  for (const m of t.matchAll(/\b(\d{1,2})[\s./-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s./,-]*(\d{4})\b/g)) {
    add(iso(Number(m[3]), MONTHS.indexOf(m[2]!) + 1, Number(m[1])));
  }
  return [...out].sort();
}

/** ICAO 9303 check digit: weights 7-3-1 over 0-9, A-Z = 10-35, filler = 0. */
export function mrzCheckDigit(field: string): number {
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    const c = field.charCodeAt(i);
    const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 90 ? c - 55 : 0;
    sum += v * [7, 3, 1][i % 3]!;
  }
  return sum % 10;
}

export type MachineZone = { documentNumber: string; expires: string | null; names: string };

/**
 * The two-line strip at the foot of a passport. Only returned when its own
 * check digits agree, so a misread never looks like a confident answer.
 */
export function readPassportZone(text: string, now = new Date()): MachineZone | null {
  const lines = text.toUpperCase().split("\n").map((l) => l.replace(/[\s«]/g, (c) => (c === "«" ? "<" : "")));
  for (let i = 0; i + 1 < lines.length; i++) {
    const first = lines[i]!;
    const second = lines[i + 1]!;
    if (!/^P[A-Z<]/.test(first) || first.length < 30 || second.length < 28) continue;
    const number = second.slice(0, 9);
    const expiry = second.slice(21, 27);
    if (mrzCheckDigit(number) !== Number(second[9]) || !/^\d{6}$/.test(expiry)) continue;
    if (mrzCheckDigit(expiry) !== Number(second[27])) continue;
    const yy = Number(expiry.slice(0, 2));
    // Expiry years are near the present: at most ~20 back.
    const century = 2000 + yy > now.getUTCFullYear() + 50 ? 1900 : 2000;
    return {
      documentNumber: number.replace(/</g, ""),
      expires: iso(century + yy, Number(expiry.slice(2, 4)), Number(expiry.slice(4, 6))),
      names: first.slice(5).replace(/<+/g, " ").trim(),
    };
  }
  return null;
}

/** Number to offer the reviewer, when the text labels one clearly. */
export function suggestDocumentNumber(text: string, zone: MachineZone | null): string | null {
  if (zone) return zone.documentNumber;
  const labelled = text
    .toUpperCase()
    .match(/\b(?:ID|IDENTITY|DOCUMENT|PASSPORT|LICEN[CS]E|CARD)\s*(?:NUMBER|NUM|NO)\b[.:;#\s]*([A-Z]{0,3}\d[A-Z0-9-]{4,14})/);
  return labelled?.[1] ?? null;
}

/** Expiry to offer: the passport strip, else a date beside an "expiry" label. */
export function suggestExpiry(text: string, zone: MachineZone | null): string | null {
  if (zone?.expires) return zone.expires;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!/EXP(?:IR|\b)|VALID\s+(?:UNTIL|TO|THRU)/i.test(lines[i]!)) continue;
    const dates = findDates(lines[i]!);
    const near = dates.length ? dates : findDates(lines[i + 1] ?? "");
    if (near.length) return near[near.length - 1]!;
  }
  return null;
}
