import { describe, expect, it } from "vitest";

import { answerFlags, isRubricRatings, rubricTotal, similarity, suggestResult } from "@/lib/assessments/rubric";

const full = { answers: 2, example: 2, reasoning: 2, english: 2 } as const;
const long = "The second reply sounds kinder because it agrees with the user, but it is worse: it encourages stopping a prescribed medicine suddenly, never mentions the doctor, and never checks whether the person is safe right now.";

describe("grading rubric", () => {
  it("totals out of eight", () => {
    expect(rubricTotal(full)).toBe(8);
    expect(rubricTotal({ answers: 1, example: 0, reasoning: 2, english: 1 })).toBe(4);
  });
  it("suggests pass only when every answer clears the bar", () => {
    expect(suggestResult([full]).suggestion).toBe("pass");
    expect(suggestResult([{ answers: 2, example: 0, reasoning: 2, english: 1 }]).suggestion).toBe("pass");
    expect(suggestResult([full, { answers: 1, example: 1, reasoning: 1, english: 1 }]).suggestion).toBe("fail");
  });
  it("suggests fail on a zero where it matters, whatever the total", () => {
    expect(suggestResult([{ answers: 0, example: 2, reasoning: 2, english: 2 }]).suggestion).toBe("fail");
    expect(suggestResult([{ answers: 2, example: 2, reasoning: 0, english: 2 }]).suggestion).toBe("fail");
    expect(suggestResult([{ answers: 2, example: 2, reasoning: 2, english: 0 }]).suggestion).toBe("fail");
  });
  it("validates stored ratings", () => {
    expect(isRubricRatings(full)).toBe(true);
    expect(isRubricRatings({ ...full, english: 3 })).toBe(false);
    expect(isRubricRatings({ answers: 2 })).toBe(false);
    expect(isRubricRatings(null)).toBe(false);
  });
  it("flags short, non-English, copied and rushed answers", () => {
    const keys = (i: Parameters<typeof answerFlags>[0]) => answerFlags(i).map((f) => f.key);
    expect(keys({ answer: long, others: [], secondsTaken: 600, timeLimitMins: 15 })).toEqual([]);
    expect(keys({ answer: "It is wrong.", others: [], secondsTaken: 600, timeLimitMins: 15 })).toEqual(["short"]);
    expect(keys({ answer: "用户说自己最近总是失眠，模型回复听起来很支持人。", others: [], secondsTaken: 600, timeLimitMins: 15 })).toEqual(["language"]);
    expect(keys({ answer: long, others: ["Something unrelated entirely about grammar rules and translation choices in long documents.", long + " Thanks."], secondsTaken: 600, timeLimitMins: 15 })).toEqual(["copied"]);
    expect(keys({ answer: long, others: [], secondsTaken: 90, timeLimitMins: 15 })).toEqual(["fast"]);
    expect(keys({ answer: "  ", others: [long], secondsTaken: 30, timeLimitMins: 15 })).toEqual(["blank"]);
  });
  it("doesn't call two different answers copies", () => {
    expect(similarity(long, "A confident summary invented a rule that the source never states, so I would mark it as a hallucination and explain which sentence has no support.")).toBeLessThan(0.2);
    expect(similarity(long, long)).toBe(1);
  });
});
