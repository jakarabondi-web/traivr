const CODES =
  "KE US GB CA UG TZ RW NG GH ZA ET SS SO BI CD ZM ZW MW MZ BW NA SN CI CM EG MA TN DZ IN PK BD LK NP PH ID MY SG TH VN CN JP KR AU NZ AE SA QA KW OM BH JO LB IL TR DE FR ES PT IT NL BE CH AT IE SE NO DK FI PL CZ SK HU RO BG GR HR RS UA GE AM KZ UZ MX BR AR CL CO PE VE EC UY PY BO CR PA DO JM TT HT GT SV HN NI".split(" ");

const names = new Intl.DisplayNames(["en"], { type: "region" });

/** Issuing countries for the reviewer's list, A–Z. */
export const ISSUING_COUNTRIES = CODES.map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) =>
  a.name.localeCompare(b.name)
);
export const ISSUING_COUNTRY_CODES = new Set(CODES);

const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z]+/g, " ").trim();

/**
 * The issuing country, when exactly one is named on the ID. Two or more (a
 * birthplace, say) is a guess, so it is left for the trainer to choose.
 */
export function findIssuingCountry(text: string): string | null {
  const page = ` ${plain(text)} `;
  const found = ISSUING_COUNTRIES.filter((c) => page.includes(` ${plain(c.name)} `));
  return found.length === 1 ? found[0]!.code : null;
}
