import { mpesaProvider } from "./mpesa";
import { paypalProvider } from "./paypal";
import { stripeConnectProvider } from "./stripe-connect";
import type { PayoutProvider, PayoutProviderKey } from "./types";

const byHand = (key: PayoutProviderKey, label: string): PayoutProvider => ({
  key,
  label,
  manual: true,
  isMocked: () => true,
  send: async () => ({ ok: false, failureReason: `${label} payments are sent by hand.`, mocked: true }),
});

const PROVIDERS: Record<PayoutProviderKey, PayoutProvider> = {
  STRIPE_CONNECT: stripeConnectProvider,
  MPESA: mpesaProvider,
  PAYPAL: paypalProvider,
  WISE: byHand("WISE", "Wise"),
};

export function getPayoutProvider(key: PayoutProviderKey): PayoutProvider {
  return PROVIDERS[key];
}

export function listPayoutProviders(): PayoutProvider[] {
  return Object.values(PROVIDERS);
}

export type { PayoutProvider, PayoutProviderKey, PayoutResult, PayoutRequestInput } from "./types";
