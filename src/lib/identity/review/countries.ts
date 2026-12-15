const CODES =
  "AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW XK".split(" ");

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
