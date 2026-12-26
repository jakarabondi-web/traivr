import { prisma } from "@/lib/db/prisma";
import { clientIpFromHeaders, hashIp, lookupIp } from "@/lib/security/geolocation";
import { clockMismatch, countryName, isDatacenterAsn, readEdgeLocation, vpnReasons } from "@/lib/security/location";
import { detectImpossibleTravel } from "@/server/services/work-location";

const HOUR = 3_600_000;

/**
 * Notes where a signed-in user is, compares it with where they were, and
 * raises a flag for staff when it changes or looks masked.
 *
 * Called at sign-up, at every sign-in, and from the page-view beacon while
 * they use the site (at most one new row every six hours unless something
 * changed). It only ever records and flags. Nothing here blocks anyone:
 * people travel, and company VPNs are normal. Never throws, so a location
 * hiccup can't break a sign-in.
 */
export async function recordLocation(input: { userId: string; headers: Headers; event: "signup" | "signin" | "visit"; deviceTimezone?: string | null }): Promise<void> {
  try {
    const edge = readEdgeLocation(input.headers);
    const ip = clientIpFromHeaders(input.headers);
    // A paid lookup is optional; when its key is set it adds known-VPN lists.
    const paid = ip && process.env.IPINFO_TOKEN ? await lookupIp(ip).catch(() => null) : null;
    const countryCode = edge.countryCode ?? paid?.countryCode?.toUpperCase() ?? null;
    if (!countryCode) return; // local development, or a network the platform can't place

    const now = new Date();
    const deviceTimezone = input.deviceTimezone?.slice(0, 64) || null;
    const signal = {
      countryCode,
      region: edge.region ?? paid?.region ?? null,
      city: edge.city ?? paid?.city ?? null,
      timezone: edge.timezone,
      asn: edge.asn,
      isVpn: paid?.isVpn ?? false,
      isProxy: paid?.isProxy ?? false,
      isDatacenter: (paid?.isDatacenter ?? false) || isDatacenterAsn(edge.asn),
      clockMismatch: clockMismatch(edge.timezone, deviceTimezone, now),
    };

    const [user, previous] = await Promise.all([
      prisma.user.findUnique({ where: { id: input.userId }, select: { homeCountry: true } }),
      prisma.locationSignal.findFirst({ where: { userId: input.userId, source: "IP_GEOLOCATION" }, orderBy: { observedAt: "desc" } }),
    ]);
    if (!user) return;

    const unchanged = previous
      && previous.countryCode === signal.countryCode && previous.city === signal.city
      && previous.isDatacenter === signal.isDatacenter && previous.clockMismatch === signal.clockMismatch
      && previous.isVpn === signal.isVpn && previous.isProxy === signal.isProxy;
    // While browsing: skip repeats. The first beacon after a sign-in still lands, because only it knows the device's clock.
    if (input.event === "visit" && unchanged && (previous.deviceTimezone !== null || !deviceTimezone) && now.getTime() - previous.observedAt.getTime() < 6 * HOUR) return;

    await prisma.locationSignal.create({
      data: { userId: input.userId, source: "IP_GEOLOCATION", ipHash: ip ? hashIp(ip) : null, deviceTimezone, event: input.event, ...signal },
    });
    if (!user.homeCountry) {
      await prisma.user.update({ where: { id: input.userId }, data: { homeCountry: signal.countryCode, homeRegion: signal.region, homeCity: signal.city, homeSetAt: now } });
    }

    // Flags are for a person to look at. One open flag of each kind at a time, so a trip doesn't bury the list.
    const raise = async (kind: string, severity: string, details: Record<string, unknown>) => {
      const open = await prisma.riskFlag.findFirst({ where: { userId: input.userId, signal: kind, status: "OPEN" }, select: { id: true } });
      if (!open) await prisma.riskFlag.create({ data: { userId: input.userId, signal: kind, severity, details: details as object } });
    };
    if (user.homeCountry && user.homeCountry !== signal.countryCode && previous?.countryCode !== signal.countryCode) {
      await raise("location_changed", "low", { signedUpIn: countryName(user.homeCountry), nowIn: countryName(signal.countryCode), city: signal.city });
    }
    const why = vpnReasons(signal);
    if (why.length > 0) await raise("vpn_suspected", signal.isVpn || signal.isProxy || (signal.isDatacenter && signal.clockMismatch) ? "medium" : "low", { why, appearsIn: countryName(signal.countryCode), deviceTimezone, network: signal.asn });
    if (previous) await detectImpossibleTravel(input.userId);
  } catch (err) {
    console.error("[location]", err instanceof Error ? err.message : err);
  }
}
