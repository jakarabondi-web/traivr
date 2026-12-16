import { appUrl } from "@/lib/app-url";

/** The few PayPal calls this app makes, without the full SDK. */

export class PayPalError extends Error {
  /** `unsure` means PayPal may have acted: no answer, or one of its own errors. */
  constructor(message: string, readonly issue: string, readonly unsure: boolean) {
    super(message);
  }
}

const live = () => process.env.PAYPAL_ENVIRONMENT !== "sandbox";

/**
 * Whether PayPal can be used. Test-mode keys never count on the public site:
 * pretend money must not mark a real invoice as paid.
 */
export function paypalReady(): boolean {
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET) return false;
  return live() || process.env.VERCEL_ENV !== "production";
}

function base(): string {
  // A stand-in server for local tests. Ignored anywhere on Vercel.
  if (process.env.PAYPAL_API_BASE && !process.env.VERCEL) return process.env.PAYPAL_API_BASE;
  return live() ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

let token: { value: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString("base64");
  // Nothing has been asked for yet at this point, so a failure here is never "unsure".
  const res = await fetch(`${base()}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new PayPalError("PayPal didn't answer. Try again in a minute.", "NO_ANSWER", false);
  });
  if (!res.ok) throw new PayPalError("PayPal refused our keys. Check PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.", "BAD_KEYS", false);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: json.access_token, until: Date.now() + (json.expires_in - 120) * 1000 };
  return token.value;
}

/** `body` may be a ready-made JSON string, for the one call that must send PayPal's bytes back unchanged. */
export async function paypal<T>(method: "GET" | "POST", path: string, body?: object | string, requestId?: string): Promise<T> {
  if (!paypalReady()) throw new PayPalError("PayPal isn't connected yet.", "NOT_CONNECTED", false);
  const bearer = await accessToken();
  const res = await fetch(`${base()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(requestId ? { "PayPal-Request-Id": requestId } : {}),
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  }).catch(() => {
    throw new PayPalError("PayPal didn't answer.", "NO_ANSWER", true);
  });
  const json = (await res.json().catch(() => null)) as (T & { name?: string; message?: string; details?: { issue?: string; description?: string }[] }) | null;
  if (!res.ok || !json) {
    const detail = json?.details?.[0];
    throw new PayPalError(detail?.description ?? json?.message ?? `PayPal answered ${res.status}.`, detail?.issue ?? json?.name ?? String(res.status), res.ok || res.status >= 500);
  }
  return json;
}

export const toPayPalAmount = (cents: number) => ({ currency_code: "USD", value: (cents / 100).toFixed(2) });
export const fromPayPalAmount = (a: { currency_code?: string; value?: string } | undefined) =>
  a?.currency_code === "USD" && a.value && /^\d+(\.\d{1,2})?$/.test(a.value) ? Math.round(Number(a.value) * 100) : null;

// --- Messages from PayPal --------------------------------------------------

const EVENTS = [
  "CHECKOUT.ORDER.APPROVED",
  "PAYMENT.CAPTURE.COMPLETED",
  "PAYMENT.CAPTURE.DENIED",
  "PAYMENT.CAPTURE.REFUNDED",
  "PAYMENT.CAPTURE.REVERSED",
  "PAYMENT.PAYOUTSBATCH.DENIED",
  "PAYMENT.PAYOUTSBATCH.SUCCESS",
  "PAYMENT.PAYOUTS-ITEM.SUCCEEDED",
  "PAYMENT.PAYOUTS-ITEM.FAILED",
  "PAYMENT.PAYOUTS-ITEM.RETURNED",
  "PAYMENT.PAYOUTS-ITEM.BLOCKED",
  "PAYMENT.PAYOUTS-ITEM.REFUNDED",
  "PAYMENT.PAYOUTS-ITEM.CANCELED",
  "PAYMENT.PAYOUTS-ITEM.UNCLAIMED",
];

let hook: string | null = null;

/** The id PayPal knows our address by. Signed up the first time it's needed, so nobody has to do it by hand. */
export async function paypalWebhookId(): Promise<string> {
  if (process.env.PAYPAL_WEBHOOK_ID) return process.env.PAYPAL_WEBHOOK_ID;
  if (hook) return hook;
  const url = `${appUrl()}/api/webhooks/paypal`;
  const { webhooks } = await paypal<{ webhooks?: { id: string; url: string }[] }>("GET", "/v1/notifications/webhooks");
  const known = webhooks?.find((w) => w.url === url);
  hook = known?.id ?? (await paypal<{ id: string }>("POST", "/v1/notifications/webhooks", { url, event_types: EVENTS.map((name) => ({ name })) })).id;
  return hook;
}

/** Asks PayPal whether it really sent this message. The body goes back byte for byte, as PayPal requires. */
export async function paypalMessageIsReal(rawBody: string, headers: Headers): Promise<boolean> {
  const h = (name: string) => headers.get(`paypal-${name}`) ?? "";
  if (!h("transmission-id") || !h("transmission-sig")) return false;
  const fields = JSON.stringify({
    transmission_id: h("transmission-id"),
    transmission_time: h("transmission-time"),
    cert_url: h("cert-url"),
    auth_algo: h("auth-algo"),
    transmission_sig: h("transmission-sig"),
    webhook_id: await paypalWebhookId(),
  });
  const answer = await paypal<{ verification_status?: string }>("POST", "/v1/notifications/verify-webhook-signature", `${fields.slice(0, -1)},"webhook_event":${rawBody}}`);
  return answer.verification_status === "SUCCESS";
}
