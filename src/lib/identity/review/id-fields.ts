import { findIssuingCountry, ISSUING_COUNTRIES } from "./countries";
import { mrzCheckDigit } from "./document-text";
import type { PrintedLine } from "./printed-lines";

/**
 * Picks the details out of the print on an ID. IDs put a value beside its
 * label or beneath it, so this works from where things sit on the card, not
 * from the order they were read in. Everything returned is a suggestion for
 * the trainer, then a reviewer, to check; nothing is guessed without a label
 * or a check digit behind it.
 */

export type IdFields = {
  country: string | null;
  number: string | null;
  /** When the card prints more than one possible number and no label could be read: theirs to pick. */
  numberChoices: string[];
  expires: string | null;
  /** The card is a kind that never prints an expiry date. */
  noExpiry: boolean;
  /** The lines each detail came from, to show the trainer. */
  from: { number: PrintedLine | null; expires: PrintedLine | null };
};

const flat = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

// ---------------------------------------------------------------- dates

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function iso(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2100 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** Dates in one piece of print. US cards put the month first; a two-digit year is read as this century. */
export function datesIn(text: string, monthFirst: boolean): string[] {
  const t = text.toUpperCase();
  const out: string[] = [];
  const add = (v: string | null) => v && !out.includes(v) && out.push(v);
  const order = (a: number, b: number, y: number) => {
    const year = y < 100 ? 2000 + y : y;
    return monthFirst ? (iso(year, a, b) ?? iso(year, b, a)) : (iso(year, b, a) ?? iso(year, a, b));
  };
  for (const m of t.matchAll(/(?<!\d)(\d{4})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{1,2})(?!\d)/g)) add(iso(Number(m[1]), Number(m[2]), Number(m[3])));
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})\s?[./\s-]\s?(\d{1,2})\s?[./\s-]\s?(\d{4}|\d{2})(?!\d)/g)) add(order(Number(m[1]), Number(m[2]), Number(m[3])));
  for (const m of t.matchAll(/(?<!\d)(\d{1,2})[\s./-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*(?:\s?\/\s?[A-Z]+)?[\s./,-]*(\d{4}|\d{2})(?!\d)/g)) {
    const y = Number(m[3]);
    add(iso(y < 100 ? 2000 + y : y, MONTHS.indexOf(m[2]!) + 1, Number(m[1])));
  }
  for (const m of t.matchAll(/(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s.]*(\d{1,2})[\s,]+(\d{4})(?!\d)/g)) add(iso(Number(m[3]), MONTHS.indexOf(m[1]!) + 1, Number(m[2])));
  return out;
}

// ------------------------------------------------- machine-readable strips

const DIGIT: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6" };
const digits = (s: string) => s.replace(/[OQDILZSBG]/g, (c) => DIGIT[c]!);

/** Number whose check digit agrees, allowing for one swapped look-alike (0 and O, 1 and I). */
function checked(number: string, check: string): string | null {
  const want = digits(check);
  if (!/^\d$/.test(want)) return null;
  if (mrzCheckDigit(number) === Number(want)) return number;
  // Only the two pairs that print alike; more would let a misread pass by luck.
  const swaps: Record<string, string> = { O: "0", "0": "O", I: "1", "1": "I" };
  const fits = [...number].flatMap((c, i) => {
    const other = swaps[c] ? number.slice(0, i) + swaps[c] + number.slice(i + 1) : null;
    return other && mrzCheckDigit(other) === Number(want) ? [other] : [];
  });
  return fits.length === 1 ? fits[0]! : null;
}

export type Strip = { number: string; expires: string; country: string | null; names: string; line: PrintedLine };

/** ISO 3166 three-letter codes for the countries on the list. */
const THREE: Record<string, string> = Object.fromEntries(
  "AFG:AF ALB:AL DZA:DZ AND:AD AGO:AO ATG:AG ARG:AR ARM:AM AUS:AU AUT:AT AZE:AZ BHS:BS BHR:BH BGD:BD BRB:BB BLR:BY BEL:BE BLZ:BZ BEN:BJ BTN:BT BOL:BO BIH:BA BWA:BW BRA:BR BRN:BN BGR:BG BFA:BF BDI:BI CPV:CV KHM:KH CMR:CM CAN:CA CAF:CF TCD:TD CHL:CL CHN:CN COL:CO COM:KM COG:CG COD:CD CRI:CR CIV:CI HRV:HR CUB:CU CYP:CY CZE:CZ DNK:DK DJI:DJ DMA:DM DOM:DO ECU:EC EGY:EG SLV:SV GNQ:GQ ERI:ER EST:EE SWZ:SZ ETH:ET FJI:FJ FIN:FI FRA:FR GAB:GA GMB:GM GEO:GE D:DE GHA:GH GRC:GR GRD:GD GTM:GT GIN:GN GNB:GW GUY:GY HTI:HT HND:HN HKG:HK HUN:HU ISL:IS IND:IN IDN:ID IRN:IR IRQ:IQ IRL:IE ISR:IL ITA:IT JAM:JM JPN:JP JOR:JO KAZ:KZ KEN:KE KIR:KI PRK:KP KOR:KR KWT:KW KGZ:KG LAO:LA LVA:LV LBN:LB LSO:LS LBR:LR LBY:LY LIE:LI LTU:LT LUX:LU MAC:MO MDG:MG MWI:MW MYS:MY MDV:MV MLI:ML MLT:MT MHL:MH MRT:MR MUS:MU MEX:MX FSM:FM MDA:MD MCO:MC MNG:MN MNE:ME MAR:MA MOZ:MZ MMR:MM NAM:NA NRU:NR NPL:NP NLD:NL NZL:NZ NIC:NI NER:NE NGA:NG MKD:MK NOR:NO OMN:OM PAK:PK PLW:PW PSE:PS PAN:PA PNG:PG PRY:PY PER:PE PHL:PH POL:PL PRT:PT QAT:QA ROU:RO RUS:RU RWA:RW KNA:KN LCA:LC VCT:VC WSM:WS SMR:SM STP:ST SAU:SA SEN:SN SRB:RS SYC:SC SLE:SL SGP:SG SVK:SK SVN:SI SLB:SB SOM:SO ZAF:ZA SSD:SS ESP:ES LKA:LK SDN:SD SUR:SR SWE:SE CHE:CH SYR:SY TWN:TW TJK:TJ TZA:TZ THA:TH TLS:TL TGO:TG TON:TO TTO:TT TUN:TN TUR:TR TKM:TM TUV:TV UGA:UG UKR:UA ARE:AE GBR:GB USA:US URY:UY UZB:UZ VUT:VU VAT:VA VEN:VE VNM:VN YEM:YE ZMB:ZM ZWE:ZW RKS:XK"
    .split(" ")
    .map((p) => p.split(":") as [string, string])
);
const countryOf = (code: string) => THREE[code.replace(/</g, "").replace(/0/g, "O").replace(/1/g, "I")] ?? null;

/** The strip on passports (two lines) and many ID cards and permits (three lines). Only believed when its own check digits agree. */
export function readStrip(lines: PrintedLine[]): Strip | null {
  const rows = lines.map((line) => ({ line, t: line.text.toUpperCase().replace(/[«‹]/g, "<").replace(/\s/g, "") }));
  const date = (s: string, check: string) => {
    const d = digits(s);
    if (!/^\d{6}$/.test(d) || mrzCheckDigit(d) !== Number(digits(check))) return null;
    return iso(2000 + Number(d.slice(0, 2)), Number(d.slice(2, 4)), Number(d.slice(4, 6)));
  };
  // Passports, and the two-line strip on some ID cards: number, country, birth, sex, expiry on one line.
  for (const { line, t } of rows) {
    for (const m of t.matchAll(/(?=([A-Z0-9<]{9})([A-Z0-9])([A-Z<]{3})([A-Z0-9]{6})([A-Z0-9])([MFX<])([A-Z0-9]{6})([A-Z0-9]))/g)) {
      const number = checked(m[1]!, m[2]!);
      const expires = date(m[7]!, m[8]!);
      if (!number || !expires || !/^\d{6}$/.test(digits(m[4]!)) || mrzCheckDigit(digits(m[4]!)) !== Number(digits(m[5]!))) continue;
      const top = rows.find((r) => /^[PIAC][A-Z<][A-Z<]{3}/.test(r.t) && r.t.includes("<<"));
      return { number: number.replace(/</g, ""), expires, country: countryOf(m[3]!), names: (top?.t.slice(5) ?? "").replace(/<+/g, " ").trim(), line };
    }
  }
  // Three-line strip: number on the first line, dates on the second.
  for (const first of rows) {
    const a = first.t.match(/^([IACV][A-Z0-9<])([A-Z<]{3})([A-Z0-9<]{9})([A-Z0-9])/);
    const number = a ? checked(a[3]!, a[4]!) : null;
    if (!a || !number) continue;
    for (const second of rows) {
      const b = second.t.match(/^([A-Z0-9]{6})([A-Z0-9])([MFX<])([A-Z0-9]{6})([A-Z0-9])/);
      const expires = b ? date(b[4]!, b[5]!) : null;
      if (!b || !expires || mrzCheckDigit(digits(b[1]!)) !== Number(digits(b[2]!))) continue;
      const names = rows.find((r) => /^[A-Z]+<+[A-Z]/.test(r.t) && r !== first && r !== second);
      return { number: number.replace(/</g, ""), expires, country: countryOf(a[2]!), names: names?.t.replace(/<+/g, " ").trim() ?? "", line: first.line };
    }
  }
  return null;
}

// --------------------------------------------------------------- country

const STATES =
  "ALABAMA ALASKA ARIZONA ARKANSAS CALIFORNIA COLORADO CONNECTICUT DELAWARE FLORIDA HAWAII IDAHO ILLINOIS INDIANA IOWA KANSAS KENTUCKY LOUISIANA MAINE MARYLAND MASSACHUSETTS MICHIGAN MINNESOTA MISSISSIPPI MISSOURI MONTANA NEBRASKA NEVADA NEWHAMPSHIRE NEWJERSEY NEWMEXICO NEWYORK NORTHCAROLINA NORTHDAKOTA OHIO OKLAHOMA OREGON PENNSYLVANIA RHODEISLAND SOUTHCAROLINA SOUTHDAKOTA TENNESSEE TEXAS UTAH VERMONT VIRGINIA WASHINGTON WESTVIRGINIA WISCONSIN WYOMING".split(" ");

/** What countries call themselves on their own cards. */
const OWN_NAMES: Array<[string, string]> =
  "SHQIPERI:AL DEUTSCHLAND:DE BUNDESREPUBLIK:DE ESPANA:ES ESPAN:ES ITALIANA:IT FRANCAISE:FR POLSKA:PL TURKIYE:TR OSTERREICH:AT SCHWEIZ:CH NEDERLANDEN:NL BELGIE:BE BRASIL:BR SUOMI:FI SVERIGE:SE NORGE:NO DANMARK:DK MAGYAR:HU HRVATSKA:HR SRBIJA:RS CESKA:CZ SLOVENSKA:SK EESTI:EE LATVIJ:LV LIETUV:LT PORTUGUESA:PT MUUNGANOWATANZANIA:TZ ESTADOSUNIDOSMEXICANOS:MX BHARAT:IN GOVERNMENTOFINDIA:IN".split(" ").map((p) => p.split(":") as [string, string]);

/** Who issued the card: the authority it names, before any country merely mentioned on it (a birthplace, say). */
export function issuerOf(lines: PrintedLine[]): string | null {
  const all = lines.map((l) => flat(l.text));
  const page = all.join(" ");
  if (/JAMHURIYAKENYA|REPUBLICOFKENYA/.test(page)) return "KE";
  if (/UNITEDSTATESOFAMERICA|USCIS|PERMANENTRESIDENT|EMPLOYMENTAUTHORI[SZ]ATION/.test(page)) return "US";
  const issuers = ISSUING_COUNTRIES.filter((c) => {
    const name = flat(c.name);
    return [`REPUBLICOF${name}`, `KINGDOMOF${name}`, `REPUBLICOFTHE${name}`, `STATEOF${name}`, `GOVERNMENTOF${name}`].some((p) => page.includes(p));
  });
  if (issuers.length === 1) return issuers[0]!.code;
  const own = OWN_NAMES.filter(([name]) => page.includes(name));
  if (own.length === 1) return own[0]![1];
  // A name cut short by glare or a finger: "REPUBLIC OF ALBAN".
  const cut = page.match(/REPUBLICOF(?:THE)?([A-Z]{4,})/)?.[1];
  const starts = cut ? ISSUING_COUNTRIES.filter((c) => flat(c.name).startsWith(cut)) : [];
  if (starts.length === 1) return starts[0]!.code;
  const licence = /DRIVER.{0,3}LICEN[SC]E|DRIVERLICENSE|IDENTIFICATIONCARD|OPERATOR/.test(page);
  if (licence && all.some((t) => t === "USA" || STATES.some((s) => t.startsWith(s)))) return "US";
  if (/DVLA|DVANORTHERN/.test(page) && /LICENCE/.test(page)) return "GB";
  return findIssuingCountry(lines.map((l) => l.text).join("\n"));
}

// ------------------------------------------------------- labels and values

/** Strongest first: a national number outranks a bare "No." */
const NUMBER_LABELS = [
  /USCIS\s?#?/,
  // "4d DL"; faint print can lose the L, but "4d D1234567" is a whole number.
  /(?:^|[^A-Z])4\s?D\.?\s*(?:D\.?\s?[LI1]?\.?\s?N?(?![A-Z0-9])|DLN?|LIC|ID|CUSTOMER)?\s*(?:NO|NUMBER|#)?[.:]?/,
  /(?:ID(?:ENTITY|ENTIFICATION)?|KITAMBULISHO)(?:\s*CARD)?\s*(?:NUMBER|NUMB|NUM|NO(?![A-Z])|#)[.:]?/,
  /PASSPORT\s*(?:NUMBER|NO(?![A-Z])|#)[.:]?/,
  /(?:DRIVER.{0,3}\s?)?LICEN[CS]E\s*(?:NUMBER|NO(?![A-Z])|#)[.:]?/,
  /DLN[.:]?/,
  /(?:^|[^A-Z])(?:DL\s?(?:NO|NUMBER|#)|LIC\s?#|LIC\.?\s?NO)[.:]?/,
  /(?:^|[^A-Z])NIN(?![A-Z])[.:]?/,
  /(?:PERSONAL|DOCUMENT|DOC|CARD|PERMIT|NATIONAL|AADHAAR|CNIC|REGISTRATION)\s*(?:ID\s*)?(?:NUMBER|NO(?![A-Z])|#)[.:]?/,
  /(?:^|[^A-Z])DL[.:]?(?=\s|\d|$)/,
];
/** "Expires" the ways IDs print it: English, then Swahili, French, Spanish, Portuguese, Italian, German, Dutch, Albanian, Polish, Turkish. */
const EXPIRY_LABEL = /EXP(?:IR[A-Z]*)?(?![A-Z])|VALID\s*(?:UNTIL|TO|THRU|TILL|ITY)|KUISHA|EXPIRA|VALABLE|VALIDIT|CADUC|VENC|VALIDADE|SCADEN|G[UÜ]LTIG|ABLAUF|GELDIG|SKADIM|WA[ZŻ]N|GE[CÇ]ERL|(?:^|\s)4\s?[B8]\s?[.:]/;
const OTHER_DATE = /BIRTH|DOB|ISSUE|ISS(?![A-Z])|DELIVR|NAISS|SINCE|KUZALIWA|KUTOLEWA/;

/** An ID number: five or more characters, mostly digits, and not a date or a phone-style measurement. */
function numberIn(text: string): string | null {
  const t = text.toUpperCase().replace(/^[\s.:#-]+/, "").trim();
  const m = t.match(/^[A-Z0-9][A-Z0-9 \-/.]{3,24}/);
  if (!m) return null;
  if (/^\d{1,2}\s?[./-]\s?\d{1,2}\s?[./-]\s?\d{2,4}$/.test(m[0].trim()) || /[A-Z]{3}\s?\d{4}$/.test(m[0].trim())) return null;
  // Groups split by single spaces belong together; a trailing word doesn't.
  const groups = m[0].trim().split(/\s+/);
  const keep: string[] = [];
  for (const g of groups) {
    if (!/\d/.test(g) && (keep.length > 0 || g.length > 3)) break;
    keep.push(g);
  }
  const value = keep.join("").replace(/[^A-Z0-9-]/g, "").replace(/^-+|-+$/g, "");
  const bare = value.replace(/-/g, "");
  // A date with a separator lost.
  if (value.includes("-") && /^\d{8}$/.test(bare) && datesIn(`${bare.slice(0, 2)}-${bare.slice(2, 4)}-${bare.slice(4)}`, false).length) return null;
  const count = bare.replace(/\D/g, "").length;
  return bare.length >= 5 && bare.length <= 20 && count >= 4 && count >= bare.length * 0.4 ? value : null;
}

/** Print beside a label on the same row, nearest first, then print just beneath it. */
function near(label: PrintedLine, lines: PrintedLine[]): PrintedLine[] {
  const left = label.x - label.w / 2;
  const right = label.x + label.w / 2;
  const beside = lines
    .filter((l) => l !== label && Math.abs(l.y - label.y) < Math.max(l.h, label.h) * 0.6 && l.x - l.w / 2 > right - label.h && l.x - l.w / 2 - right < label.h * 9)
    .sort((a, b) => a.x - b.x)
    .slice(0, 1);
  const below = lines
    .filter((l) => l !== label && l.y > label.y + label.h * 0.35 && l.y - label.y < Math.max(l.h, label.h) * 2.6 && l.x - l.w / 2 < right && l.x + l.w / 2 > left && Math.abs(l.x - l.w / 2 - left) < Math.max(label.w, l.w) * 0.6 + label.h)
    .sort((a, b) => a.y - b.y)
    .slice(0, 2);
  return [...below.slice(0, 1), ...beside, ...below.slice(1)];
}

function findNumber(lines: PrintedLine[], country: string | null): { value: string; line: PrintedLine } | null {
  for (const label of NUMBER_LABELS) {
    for (const line of lines) {
      const t = line.text.toUpperCase();
      const m = t.match(label);
      if (!m || /SERIAL/.test(t.slice(0, m.index! + 8)) ) continue;
      const own = numberIn(t.slice(m.index! + m[0].length));
      if (own) return { value: own, line };
      for (const l of near(line, lines)) {
        const value = numberIn(l.text);
        if (value) return { value, line: l };
      }
    }
  }
  // UK and European licences number their fields; 5 is the licence number.
  if (country !== "US" && lines.some((l) => /DRIVING|LICEN[CS]E|PERMIS|F[UÜ]HRERSCHEIN/i.test(l.text))) {
    for (const line of lines) {
      if (!/^5\s?[.,:]?\s?[A-Z0-9]/.test(line.text.toUpperCase())) continue;
      const value = numberIn(line.text.replace(/^5\s?[.,:]?\s?/, ""));
      if (value) return { value, line };
    }
    for (const label of lines.filter((l) => /^5\s?[.,:]?$/.test(l.text))) {
      const beside = near(label, lines).map((l) => ({ value: numberIn(l.text), line: l })).find((v) => v.value);
      if (beside) return { value: beside.value!, line: beside.line };
    }
  }
  return null;
}

/** Everything on the card that looks like an ID number, for when no label could be read. */
function looseNumbers(lines: PrintedLine[]): Array<{ value: string; line: PrintedLine }> {
  const loose = lines.filter((l) => !/SERIAL/i.test(l.text)).flatMap((line) => {
    const value = /^[A-Z0-9 -]+$/i.test(line.text) && line.confidence > 0.9 ? numberIn(line.text) : null;
    return value && value.replace(/-/g, "").length >= 7 ? [{ value, line }] : [];
  });
  return loose.filter((a, i) => loose.findIndex((b) => b.value === a.value) === i).slice(0, 3);
}

function findExpiry(lines: PrintedLine[], monthFirst: boolean, now: Date): { value: string; line: PrintedLine } | null {
  for (const line of lines) {
    const t = line.text.toUpperCase();
    const m = t.match(EXPIRY_LABEL);
    if (!m) continue;
    const own = datesIn(t.slice(m.index!), monthFirst);
    if (own[0]) return { value: own[0], line };
    for (const l of near(line, lines)) {
      if (OTHER_DATE.test(l.text.toUpperCase())) continue;
      const found = datesIn(l.text, monthFirst);
      // "Issued – expires" pairs share one line: the later one is the expiry.
      if (found.length) return { value: [...found].sort().at(-1)!, line: l };
    }
  }
  // Label unreadable: of the dates on an ID, only its expiry can be ahead of today.
  const ahead = lines.flatMap((line) => datesIn(line.text, monthFirst).map((value) => ({ value, line }))).filter((d) => d.value > now.toISOString().slice(0, 10));
  if (new Set(ahead.map((d) => d.value)).size === 1) return ahead[0]!;
  // Or a pair a whole number of years apart, give or take a day: issued, then expires.
  const all = lines.flatMap((line) => datesIn(line.text, monthFirst).map((value) => ({ value, line })));
  const ends = all.filter((b) =>
    all.some((a) => {
      const years = (Date.parse(b.value) - Date.parse(a.value)) / 86_400_000 / 365.2425;
      const whole = Math.round(years);
      return whole >= 3 && whole <= 15 && Math.abs(years - whole) < 0.006;
    })
  );
  if (new Set(ends.map((d) => d.value)).size === 1) return ends[0]!;
  return null;
}

export function readFields(lines: PrintedLine[], now = new Date()): IdFields {
  const strip = readStrip(lines);
  const country = strip?.country ?? issuerOf(lines);
  const number = strip ? { value: strip.number, line: strip.line } : findNumber(lines, country);
  const loose = number ? [] : looseNumbers(lines);
  const only = loose.length === 1 ? loose[0]! : null;
  const expiry = strip ? { value: strip.expires, line: strip.line } : findExpiry(lines, country === "US", now);
  const page = lines.map((l) => flat(l.text)).join(" ");
  // Kenya's earlier card carries a serial number and an issue date, never an expiry.
  const noExpiry = !expiry && country === "KE" && /SERIALNUMBER/.test(page) && !/EXPIR|KUISHA/.test(page);
  return { country, number: (number ?? only)?.value ?? null, numberChoices: loose.length > 1 ? loose.map((l) => l.value) : [], expires: expiry?.value ?? null, noExpiry, from: { number: (number ?? only)?.line ?? null, expires: expiry?.line ?? null } };
}

/** What sort of ID the print says it is. Null when there's too little to tell. */
export function documentKind(text: string, hasNumber: boolean): "PASSPORT" | "DRIVERS_LICENCE" | "RESIDENCE_PERMIT" | "NATIONAL_ID" | null {
  const t = text.toUpperCase();
  if (/^P[A-Z<][A-Z<]{3}[A-Z]+<|\bPASSPORT\b|PASSEPORT|PASAPORTE|REISEPASS/m.test(t)) return "PASSPORT";
  if (/DRIV(?:ER|ING).{0,4}\s?LICEN[CS]E|PERMIS DE CONDUIRE|F[UÜ]HRERSCHEIN/.test(t)) return "DRIVERS_LICENCE";
  if (/PERMANENT\s?RESIDENT|RESIDEN(?:CE|T)\s?PERMIT|TITRE DE S[EÉ]JOUR/.test(t)) return "RESIDENCE_PERMIT";
  return hasNumber ? "NATIONAL_ID" : null;
}
