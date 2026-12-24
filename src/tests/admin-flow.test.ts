import { describe, expect, it } from "vitest";

import { assessmentGradedEmail, staffDigestEmail } from "@/emails/trainer";
import { isTestAccount } from "@/lib/utils/test-account";

describe("test accounts", () => {
  it("matches the demo seed and example addresses only", () => {
    expect(isTestAccount("applicant@traivr.demo")).toBe(true);
    expect(isTestAccount("applicant@trainora.demo")).toBe(true);
    expect(isTestAccount("P3@Example.com")).toBe(true);
    expect(isTestAccount("someone@gmail.com")).toBe(false);
    expect(isTestAccount("demo@traivr.com")).toBe(false);
    expect(isTestAccount("me@example.company")).toBe(false);
  });
});

describe("assessment result email", () => {
  it("tells a pass what happens next and includes escaped feedback", () => {
    const m = assessmentGradedEmail("Ada", "Science exam", true, "Strong <b>reasoning</b>.");
    expect(m.subject).toBe("You passed your assessment");
    expect(m.html).toContain("Strong &lt;b&gt;reasoning&lt;/b&gt;.");
    expect(m.html).toContain("/trainer/dashboard");
  });
  it("tells a fail where to look, and leaves the feedback block out when there is none", () => {
    const m = assessmentGradedEmail("Ada", "Science exam", false, "  ");
    expect(m.html).toContain("didn't pass");
    expect(m.html).toContain("/trainer/assessments");
    expect(m.html).not.toContain("Feedback from the reviewer");
  });
});

describe("staff digest email", () => {
  it("totals what is waiting and links each line", () => {
    const m = staffDigestEmail([
      { count: 3, text: "applicants with an exam waiting for you to grade", path: "/admin/assessments" },
      { count: 1, text: "application ready for your decision", path: "/admin/applications?view=ready" },
    ]);
    expect(m.subject).toContain("4 things waiting");
    expect(m.html).toContain("/admin/assessments");
    expect(m.html).toContain("/admin/applications?view=ready");
  });
});
