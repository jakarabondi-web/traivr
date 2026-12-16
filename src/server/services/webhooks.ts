import { createHmac } from "node:crypto";
import type { Prisma, Webhook } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";

/**
 * Outbound webhook delivery.
 *
 * Each event is tried three times within a few seconds. If the endpoint is
 * still down it is kept and tried again with growing gaps for about three
 * days: by the daily job, and sooner whenever anything else is sent to the
 * same organization. Every attempt is recorded in WebhookDelivery, so "did
 * this fire, and what happened" is always answerable. An event can arrive
 * twice, so receivers should ignore an id they've already handled.
 */

const DELIVERY_TIMEOUT_MS = 8000;
const QUICK_GAPS_MS = [1500, 4000];
/** Hours until the next try, by number of rounds already made. */
const LATER_HOURS = [1, 4, 12, 24, 36];

/** Names must stay in sync with what the client dashboard's event picker offers. */
export const WEBHOOK_EVENTS = ["task.reviewed", "task.completed", "export.ready", "project.live", "test.ping"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

function signPayload(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

/** Addresses inside a network, which no customer endpoint should be. */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" || h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local") ||
    /^(0|10|127)\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h === "::1" || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h) || h.startsWith("::ffff:")
  );
}

async function post(webhook: Pick<Webhook, "url" | "secret">, id: string, event: string, body: string): Promise<{ statusCode: number | null; success: boolean }> {
  if (isPrivateHost(new URL(webhook.url).hostname)) return { statusCode: null, success: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
  try {
    const res = await fetch(webhook.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-traivr-event": event,
        "x-traivr-delivery": id,
        "x-traivr-signature": signPayload(webhook.secret, body),
      },
      body,
      signal: controller.signal,
      redirect: "manual",
    });
    return { statusCode: res.status, success: res.ok };
  } catch {
    // Network error, timeout, DNS failure. The delivery row records it.
    return { statusCode: null, success: false };
  } finally {
    clearTimeout(timeout);
  }
}

const bodyOf = (id: string, event: string, payload: unknown, sentAt: Date) => JSON.stringify({ id, event, data: payload, sent_at: sentAt.toISOString() });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Sends one recorded delivery, with quick retries, and schedules another round if it still fails. */
async function attempt(deliveryId: string, quickGaps = QUICK_GAPS_MS): Promise<{ statusCode: number | null; success: boolean }> {
  const d = await prisma.webhookDelivery.findUnique({ where: { id: deliveryId }, include: { webhook: true } });
  if (!d || d.success) return { statusCode: d?.statusCode ?? null, success: Boolean(d?.success) };
  const body = bodyOf(d.id, d.event, d.payload, d.createdAt);
  let result = await post(d.webhook, d.id, d.event, body);
  for (const gap of quickGaps) {
    if (result.success) break;
    await pause(gap);
    result = await post(d.webhook, d.id, d.event, body);
  }
  const hours = LATER_HOURS[d.attempts - 1];
  await prisma.webhookDelivery.update({
    where: { id: d.id },
    data: {
      ...result,
      attempts: d.attempts + 1,
      nextAttemptAt: result.success || hours === undefined ? null : new Date(Date.now() + hours * 3_600_000),
    },
  });
  return result;
}

/**
 * Fires `event` at every active webhook this organization has subscribed to
 * it. Never throws — a third party's endpoint being slow or broken must not
 * fail the request that triggered the event. Call it through `later()`.
 */
export async function dispatchWebhookEvent(
  organizationId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>
): Promise<void> {
  const webhooks = await prisma.webhook.findMany({
    where: { organizationId, isActive: true, events: { has: event } },
    select: { id: true },
  });
  if (webhooks.length === 0) return;

  await Promise.all(
    webhooks.map(async (webhook) => {
      const delivery = await prisma.webhookDelivery.create({
        // Due soon even if this process dies before the first try finishes.
        data: { webhookId: webhook.id, event, payload: payload as Prisma.InputJsonValue, nextAttemptAt: new Date(Date.now() + 600_000) },
        select: { id: true },
      });
      await attempt(delivery.id);
    })
  );
  await retryDueWebhooks(organizationId);
}

/** Tries again everything that is due. Returns how many got through. */
export async function retryDueWebhooks(organizationId?: string, limit = 25): Promise<{ tried: number; delivered: number }> {
  const due = await prisma.webhookDelivery.findMany({
    where: { success: false, nextAttemptAt: { lte: new Date() }, webhook: { isActive: true, ...(organizationId ? { organizationId } : {}) } },
    orderBy: { nextAttemptAt: "asc" },
    take: limit,
    select: { id: true },
  });
  let delivered = 0;
  for (const d of due) if ((await attempt(d.id, [])).success) delivered++;
  return { tried: due.length, delivered };
}

/** Sends a test event now and reports what came back. */
export async function sendTestWebhook(webhookId: string): Promise<{ statusCode: number | null; success: boolean }> {
  const delivery = await prisma.webhookDelivery.create({ data: { webhookId, event: "test.ping", payload: { message: "Hello from Traivr" } }, select: { id: true } });
  const result = await attempt(delivery.id, []);
  await prisma.webhookDelivery.update({ where: { id: delivery.id }, data: { nextAttemptAt: null } });
  return result;
}
