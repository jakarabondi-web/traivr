import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { stripeSignatureValid } from "@/lib/payments/stripe-api";
import { parseSource, sourceFromUrl } from "@/lib/signup-source";
import { taskStatusFor } from "@/lib/tasks/task-state";

describe("taskStatusFor", () => {
  it("goes back in the pool when a try is rejected, until it's clearly the task's fault", () => {
    expect(taskStatusFor(["rejected"], 1)).toBe("UNASSIGNED");
    expect(taskStatusFor(["rejected", "rejected"], 1)).toBe("UNASSIGNED");
    expect(taskStatusFor(["rejected", "rejected", "rejected"], 1)).toBe("REJECTED");
    expect(taskStatusFor(["rejected", "approved"], 1)).toBe("APPROVED");
  });
  it("waits for everyone when several people are needed", () => {
    expect(taskStatusFor(["approved"], 3)).toBe("UNASSIGNED");
    expect(taskStatusFor(["approved", "submitted", "open"], 3)).toBe("SUBMITTED");
    expect(taskStatusFor(["approved", "approved", "revision"], 3)).toBe("REVISION_REQUESTED");
    expect(taskStatusFor(["approved", "approved", "approved"], 3)).toBe("APPROVED");
  });
});

describe("stripeSignatureValid", () => {
  const now = 1_800_000_000_000;
  const t = now / 1000;
  const sign = (body: string, secret = "whsec", at = t) => `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;
  it("accepts Stripe's own message and nothing else", () => {
    expect(stripeSignatureValid("{}", sign("{}"), "whsec", now)).toBe(true);
    expect(stripeSignatureValid('{"a":1}', sign("{}"), "whsec", now)).toBe(false);
    expect(stripeSignatureValid("{}", sign("{}", "other"), "whsec", now)).toBe(false);
    expect(stripeSignatureValid("{}", sign("{}", "whsec", t - 600), "whsec", now)).toBe(false);
    expect(stripeSignatureValid("{}", null, "whsec", now)).toBe(false);
  });
});

describe("where a sign-up came from", () => {
  const read = (q: string) => parseSource(sourceFromUrl(new URLSearchParams(q)) ?? undefined);
  it("reads invites and campaigns", () => {
    expect(read("ref=ab2cdef")).toEqual({ ref: "AB2CDEF", source: "invite" });
    expect(read("utm_source=linkedin&utm_campaign=dec")).toEqual({ ref: null, source: "linkedin/dec" });
    expect(sourceFromUrl(new URLSearchParams("page=2"))).toBeNull();
  });
  it("drops anything unexpected", () => {
    expect(read("utm_source=<script>|x;").source).toBe("scriptx");
  });
});
