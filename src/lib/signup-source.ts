/** Set only when someone follows a tagged or invite link. See the cookie policy. */
export const SOURCE_COOKIE = "traivr_from";
export const SOURCE_DAYS = 30;

const clean = (v: string | null, max: number) => (v ?? "").replace(/[^\w.-]/g, "").slice(0, max);

/** What to remember from a link such as /apply?ref=AB12CD or /?utm_source=linkedin. Null when it isn't tagged. */
export function sourceFromUrl(params: URLSearchParams): string | null {
  const ref = clean(params.get("ref"), 12).toUpperCase();
  const from = [params.get("utm_source"), params.get("utm_campaign")].map((v) => clean(v, 40)).filter(Boolean).join("/");
  if (!ref && !from) return null;
  return `${ref}|${from}`;
}

export function parseSource(raw: string | undefined): { ref: string | null; source: string | null } {
  const [ref = "", from = ""] = (raw ?? "").split("|");
  return { ref: clean(ref, 12).toUpperCase() || null, source: from.replace(/[^\w./-]/g, "").slice(0, 81) || (ref ? "invite" : null) };
}
