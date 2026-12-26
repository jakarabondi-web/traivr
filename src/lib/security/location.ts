/**
 * Where a signed-in user appears to be, and whether that looks masked.
 *
 * Coarse by design: country, region and city from the IP address, as the
 * hosting platform reports them on every request. No GPS, and the IP itself
 * is never stored. Everything here is evidence for a person to review; none
 * of it blocks or penalises an account by itself. Travel, mobile networks
 * and company VPNs all trip these signals honestly.
 */

export type EdgeLocation = { countryCode: string | null; region: string | null; city: string | null; timezone: string | null; asn: string | null };

/** Reads the location the platform attaches to each request. All null off-platform (local development). */
export function readEdgeLocation(headers: Headers): EdgeLocation {
  const get = (name: string) => {
    const v = headers.get(name);
    if (!v) return null;
    try { return decodeURIComponent(v).slice(0, 80); } catch { return v.slice(0, 80); }
  };
  const asn = get("x-vercel-ip-as-number");
  return {
    countryCode: get("x-vercel-ip-country")?.toUpperCase() ?? null,
    region: get("x-vercel-ip-country-region"),
    city: get("x-vercel-ip-city"),
    timezone: get("x-vercel-ip-timezone"),
    asn: asn ? `AS${asn.replace(/^AS/i, "")}` : null,
  };
}

/**
 * Networks that host servers, not homes or phones. A person browsing from
 * one is almost always on a VPN, proxy or remote desktop. Not exhaustive:
 * it covers the big cloud hosts and the networks most consumer VPNs rent.
 */
const DATACENTER_ASNS = new Set([
  "AS16509", "AS14618", "AS8987", // Amazon
  "AS15169", "AS396982", // Google Cloud
  "AS8075", // Microsoft Azure
  "AS14061", // DigitalOcean
  "AS63949", // Linode / Akamai
  "AS20473", // Vultr
  "AS16276", // OVH
  "AS24940", "AS213230", // Hetzner
  "AS51167", // Contabo
  "AS9009", // M247 (rented by many VPN brands)
  "AS60068", "AS212238", // Datacamp / CDN77 (VPN brands)
  "AS136787", "AS147049", // PacketHub (VPN brands)
  "AS62240", // Clouvider
  "AS60781", "AS28753", "AS30633", // Leaseweb
  "AS46562", // Performive
  "AS53667", // FranTech / BuyVM
  "AS36352", // ColoCrossing
  "AS13335", // Cloudflare (WARP, proxies)
  "AS31898", // Oracle Cloud
  "AS45102", // Alibaba Cloud
  "AS132203", // Tencent Cloud
  "AS202425", "AS208323", // IP Volume / foundation hosts used by proxies
  "AS174", // Cogent
  "AS3223", // Voxility
  "AS49981", // WorldStream
  "AS206092", "AS212815", // IPXO / Dyjix resale ranges
]);
export const isDatacenterAsn = (asn: string | null) => Boolean(asn && DATACENTER_ASNS.has(asn.toUpperCase()));

/** Minutes ahead of UTC for a time zone at a moment. Null for a zone name the runtime doesn't know. */
export function offsetMinutes(timeZone: string, at: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(at);
    const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Math.round((Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute")) - at.getTime()) / 60_000);
  } catch { return null; }
}

/**
 * True when the device's clock is two hours or more away from the clock at
 * the IP address's location. A laptop in Nairobi behind a New York VPN
 * still says Nairobi time. Two hours, not one, because IP location is only
 * city-accurate and people live near time zone lines.
 */
export function clockMismatch(ipTimezone: string | null, deviceTimezone: string | null, at: Date): boolean {
  if (!ipTimezone || !deviceTimezone) return false;
  const a = offsetMinutes(ipTimezone, at), b = offsetMinutes(deviceTimezone, at);
  return a != null && b != null && Math.abs(a - b) >= 120;
}

const names = new Intl.DisplayNames(["en"], { type: "region" });
/** "KE" -> "Kenya". Falls back to the code. */
export function countryName(code: string | null | undefined): string {
  if (!code) return "Unknown";
  try { return names.of(code.toUpperCase()) ?? code; } catch { return code; }
}

const loose = (s: string) => s.toLowerCase().replace(/^the /, "").replace(/[^a-z]/g, "");
const ALIASES: Record<string, string> = { unitedstatesofamerica: "unitedstates", usa: "unitedstates", uk: "unitedkingdom", greatbritain: "unitedkingdom", turkey: "turkiye", czechrepublic: "czechia", ivorycoast: "cotedivoire", southkorea: "korea", republicofkorea: "korea", russia: "russianfederation", vietnam: "vietnam" };
const canon = (s: string) => { const l = loose(s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")); return ALIASES[l] ?? l; };
/** Does a typed country name ("United States") mean this country code ("US")? */
export const sameCountry = (name: string, code: string) => canon(name) === canon(countryName(code)) || canon(name) === canon(code);

export type Sighting = { countryCode: string | null; city: string | null; isVpn: boolean; isProxy: boolean; isDatacenter: boolean; clockMismatch: boolean; observedAt: Date };
export type LocationAlert = { key: "away_from_signup" | "not_declared_country" | "not_document_country" | "vpn"; label: string; detail: string };

/** Why someone may be hiding their connection, in words. Empty when nothing suggests it. */
export function vpnReasons(s: Pick<Sighting, "isVpn" | "isProxy" | "isDatacenter" | "clockMismatch">): string[] {
  return [
    s.isVpn ? "known VPN address" : null,
    s.isProxy ? "known proxy address" : null,
    s.isDatacenter ? "connection comes from a hosting network, not a home or mobile one" : null,
    s.clockMismatch ? "device clock doesn't match the location of the connection" : null,
  ].filter((x): x is string => x !== null);
}

/** What a reviewer should know about where this person is now, compared with what's on file. */
export function locationAlerts(input: { latest: Sighting | null; homeCountry: string | null; declaredCountry: string | null; documentCountry: string | null }): LocationAlert[] {
  const { latest } = input;
  if (!latest) return [];
  const alerts: LocationAlert[] = [];
  const now = latest.countryCode;
  if (now && input.homeCountry && now !== input.homeCountry) {
    alerts.push({ key: "away_from_signup", label: "Different country from sign-up", detail: `Signed up from ${countryName(input.homeCountry)}, now in ${countryName(now)}.` });
  }
  if (now && input.declaredCountry && !sameCountry(input.declaredCountry, now)) {
    alerts.push({ key: "not_declared_country", label: "Not in the country on their profile", detail: `Profile says ${input.declaredCountry}, connection is from ${countryName(now)}.` });
  }
  if (now && input.documentCountry && input.documentCountry.toUpperCase() !== now) {
    alerts.push({ key: "not_document_country", label: "Not in the country of their ID", detail: `ID is from ${countryName(input.documentCountry)}, connection is from ${countryName(now)}.` });
  }
  const why = vpnReasons(latest);
  if (why.length > 0) alerts.push({ key: "vpn", label: "Likely VPN or proxy", detail: `${why.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) });
  return alerts;
}
