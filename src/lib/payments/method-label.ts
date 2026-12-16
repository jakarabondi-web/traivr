import { decryptFieldOrLegacy } from "@/lib/security/field-encryption";

type Account = { provider: string; externalId: string | null; mpesaPhoneNumber: string | null };

/** Where a payout goes, in words: "M-Pesa · 2547…". Server only: the details are stored encrypted. */
export function payoutMethodLabel(a: Account): string {
  if (a.provider === "MPESA") return `M-Pesa · ${a.mpesaPhoneNumber ? decryptFieldOrLegacy(a.mpesaPhoneNumber) : "unknown number"}`;
  if (a.provider === "PAYPAL" || a.provider === "WISE") return `${a.provider === "PAYPAL" ? "PayPal" : "Wise"} · ${a.externalId ? decryptFieldOrLegacy(a.externalId) : "unknown account"}`;
  return "Bank account via Stripe";
}
