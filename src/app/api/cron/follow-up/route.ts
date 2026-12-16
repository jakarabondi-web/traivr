import { NextResponse } from "next/server";

import { flagOverdueInvoices } from "@/server/services/invoices";
import { syncOpenPayPalPayouts } from "@/server/services/paypal-payouts";
import { sendOnboardingReminders } from "@/server/services/reminders";
import { retryDueWebhooks } from "@/server/services/webhooks";

export const maxDuration = 60;

/** GET /api/cron/follow-up: daily. Retries client alerts that didn't get through, and reminds trainers who stopped part way. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const [alerts, reminders, overdue, paypal] = await Promise.allSettled([retryDueWebhooks(), sendOnboardingReminders(), flagOverdueInvoices(), syncOpenPayPalPayouts()]);
  for (const r of [alerts, reminders, overdue, paypal]) if (r.status === "rejected") console.error("[follow-up]", r.reason);
  return NextResponse.json(
    { ok: alerts.status === "fulfilled" && reminders.status === "fulfilled" && overdue.status === "fulfilled" && paypal.status === "fulfilled", alerts: alerts.status === "fulfilled" ? alerts.value : null, reminders: reminders.status === "fulfilled" ? reminders.value : null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
