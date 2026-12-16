import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Alerts to a client's server: every try is recorded, a broken endpoint never
 * throws back into the request that caused the event, and a failed alert is
 * tried again later.
 */

type Delivery = { id: string; webhookId: string; event: string; payload: unknown; success: boolean; statusCode: number | null; attempts: number; nextAttemptAt: Date | null; createdAt: Date };
const WEBHOOKS = [
  { id: "wh-1", url: "https://client.example/hook", secret: "shh", isActive: true },
  { id: "wh-2", url: "https://other.example/hook", secret: "shh2", isActive: true },
];
let subscribed: typeof WEBHOOKS = [];
let rows: Delivery[] = [];
const findWebhooks = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    webhook: { findMany: (args: unknown) => { findWebhooks(args); return Promise.resolve(subscribed); } },
    webhookDelivery: {
      create: ({ data }: { data: Partial<Delivery> }) => {
        const row = { success: false, statusCode: null, attempts: 1, nextAttemptAt: null, createdAt: new Date(), ...data, id: `d-${rows.length + 1}` } as Delivery;
        rows.push(row);
        return Promise.resolve(row);
      },
      findUnique: ({ where }: { where: { id: string } }) => {
        const row = rows.find((r) => r.id === where.id);
        return Promise.resolve(row ? { ...row, webhook: WEBHOOKS.find((w) => w.id === row.webhookId) } : null);
      },
      update: ({ where, data }: { where: { id: string }; data: Partial<Delivery> }) => Promise.resolve(Object.assign(rows.find((r) => r.id === where.id)!, data)),
      findMany: () => Promise.resolve(rows.filter((r) => !r.success && r.nextAttemptAt && r.nextAttemptAt <= new Date())),
    },
  },
}));

const { dispatchWebhookEvent, retryDueWebhooks } = await import("@/server/services/webhooks");
const answer = (status: number) => (fetch as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: status < 300, status });

/** Runs to the end without really waiting between quick tries. */
async function dispatch(...args: Parameters<typeof dispatchWebhookEvent>) {
  const done = dispatchWebhookEvent(...args);
  await vi.runAllTimersAsync();
  return done;
}

beforeEach(() => {
  vi.useFakeTimers();
  rows = [];
  subscribed = [WEBHOOKS[0]!];
  findWebhooks.mockReset();
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => vi.useRealTimers());

describe("dispatchWebhookEvent", () => {
  it("does nothing when nobody is listening", async () => {
    subscribed = [];
    await dispatch("org-1", "task.reviewed", {});
    expect(fetch).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it("only looks at active alerts for that event and organization", async () => {
    subscribed = [];
    await dispatch("org-1", "export.ready", {});
    expect(findWebhooks).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId: "org-1", isActive: true, events: { has: "export.ready" } } }));
  });

  it("signs the exact body, and gives each alert an id that repeats on a retry", async () => {
    answer(500);
    await dispatch("org-1", "task.reviewed", { task_id: "t1" });
    const calls = (fetch as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.length).toBeGreaterThan(1);
    const { body, headers } = calls[0]![1];
    expect(headers["x-traivr-signature"]).toBe(createHmac("sha256", "shh").update(body).digest("hex"));
    expect(headers["x-traivr-event"]).toBe("task.reviewed");
    expect(JSON.parse(body)).toMatchObject({ id: "d-1", event: "task.reviewed", data: { task_id: "t1" } });
    expect(calls.at(-1)![1].body).toBe(body);
  });

  it("records a delivery that got through and stops there", async () => {
    answer(200);
    await dispatch("org-1", "task.reviewed", {});
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ success: true, statusCode: 200, nextAttemptAt: null });
  });

  it("never throws, and plans another try after a failure", async () => {
    (fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("network"));
    await expect(dispatch("org-1", "task.reviewed", {})).resolves.toBeUndefined();
    expect(rows[0]).toMatchObject({ success: false, statusCode: null });
    expect(rows[0]!.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("delivers a failed alert later, once the endpoint is back", async () => {
    answer(503);
    await dispatch("org-1", "task.reviewed", {});
    answer(200);
    expect(await retryDueWebhooks()).toEqual({ tried: 0, delivered: 0 });
    vi.setSystemTime(rows[0]!.nextAttemptAt!.getTime() + 1);
    expect(await retryDueWebhooks()).toEqual({ tried: 1, delivered: 1 });
  });

  it("gives up in the end", async () => {
    answer(500);
    await dispatch("org-1", "task.reviewed", {});
    for (let i = 0; i < 20 && rows[0]!.nextAttemptAt; i++) {
      vi.setSystemTime(rows[0]!.nextAttemptAt.getTime() + 1);
      await retryDueWebhooks();
    }
    expect(rows[0]).toMatchObject({ success: false, nextAttemptAt: null });
  });

  it("delivers to each listener on its own", async () => {
    subscribed = WEBHOOKS;
    answer(200);
    await dispatch("org-1", "task.reviewed", {});
    expect(rows.map((r) => r.success)).toEqual([true, true]);
  });
});
