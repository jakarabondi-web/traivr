import { appUrl } from "@/lib/app-url";
import { prisma } from "@/lib/db/prisma";
import { stripe, stripeGet } from "@/lib/payments/stripe-api";

/** Opens Stripe's own page where a trainer enters their bank details. We never see them. */
export async function startBankSetup(user: { id: string; email: string }, country: string): Promise<string> {
  let account = await prisma.paymentAccount.findFirst({ where: { userId: user.id, provider: "STRIPE_CONNECT" } });
  if (!account) {
    const created = await stripe<{ id: string }>(
      "accounts",
      { type: "express", country, email: user.email, business_type: "individual", "capabilities[transfers][requested]": "true", ...(country === "US" ? {} : { "capabilities[card_payments][requested]": "true" }) },
      `connect-${user.id}-${country}`
    );
    account = await prisma.paymentAccount.create({ data: { userId: user.id, provider: "STRIPE_CONNECT", externalId: created.id } });
  }
  const link = await stripe<{ url: string }>("account_links", {
    account: account.externalId!,
    type: "account_onboarding",
    refresh_url: `${appUrl()}/trainer/payments?bank=again`,
    return_url: `${appUrl()}/trainer/payments?bank=done`,
  });
  return link.url;
}

/** Asks Stripe whether the trainer finished, and remembers it. */
export async function checkBankSetup(userId: string): Promise<void> {
  const account = await prisma.paymentAccount.findFirst({ where: { userId, provider: "STRIPE_CONNECT", verifiedAt: null } });
  if (!account?.externalId) return;
  const remote = await stripeGet<{ payouts_enabled?: boolean; capabilities?: { transfers?: string } }>(`accounts/${account.externalId}`);
  if (remote.payouts_enabled && remote.capabilities?.transfers === "active") {
    await prisma.paymentAccount.update({ where: { id: account.id }, data: { verifiedAt: new Date() } });
  }
}
