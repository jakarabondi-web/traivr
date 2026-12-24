import type { Prisma } from "@prisma/client";

/**
 * Accounts made for testing: the demo seed's *.demo addresses and
 * @example.com / @example.org, which can't receive mail. One rule, used
 * everywhere staff count or list real people.
 */
export const isTestAccount = (email: string) => /\.demo$|@example\.(com|org)$/i.test(email);

/** The same rule as a database filter. Spread into a `where` on User, or use under `NOT`. */
export const TEST_ACCOUNT_WHERE: Prisma.UserWhereInput = {
  OR: [
    { email: { endsWith: ".demo", mode: "insensitive" } },
    { email: { endsWith: "@example.com", mode: "insensitive" } },
    { email: { endsWith: "@example.org", mode: "insensitive" } },
  ],
};
