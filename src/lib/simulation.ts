/**
 * Whether unconfigured integrations may return simulated outcomes.
 *
 * Simulated identity decisions and payouts exist so the workflow can be
 * exercised in development. On a deployed build they are indistinguishable
 * from the real thing to the people relying on them: a trainer is told they
 * were paid, an admin is told someone's ID was checked. So any production
 * build — Vercel previews included, since they can share the live database —
 * refuses instead.
 */
export function simulationsAllowed(): boolean {
  return process.env.NODE_ENV !== "production";
}

/** Session ids issued by the simulated identity provider. */
export const SIMULATED_IDENTITY_PREFIX = "mock_";

/**
 * True when an identity record came from the simulator and must not be
 * honoured here. Covers rows recorded before simulation was blocked, and
 * keeps holding after a real vendor is connected.
 */
export function isDisallowedSimulatedIdentity(providerRef: string | null | undefined): boolean {
  return !simulationsAllowed() && Boolean(providerRef?.startsWith(SIMULATED_IDENTITY_PREFIX));
}

/** An identity record's status, with simulated results read as not started. */
export function effectiveIdentityStatus<S extends string>(
  record: { status: S; providerRef: string | null } | null | undefined
): S | "NOT_STARTED" {
  if (!record || isDisallowedSimulatedIdentity(record.providerRef)) return "NOT_STARTED";
  return record.status;
}
