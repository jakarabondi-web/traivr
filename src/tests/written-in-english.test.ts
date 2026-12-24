import { describe, expect, it } from "vitest";

import { writtenInEnglish } from "@/lib/utils/written-in-english";

describe("writtenInEnglish", () => {
  it("accepts ordinary English, with numbers and punctuation", () => {
    expect(writtenInEnglish("The second reply sounds kinder, but it tells the user to stop a medication in 2 days.")).toBe(true);
  });
  it("accepts accented names and a quoted foreign word", () => {
    expect(writtenInEnglish("José's reply cites the 東京 office correctly, but the résumé advice is wrong and unsafe.")).toBe(true);
  });
  it("rejects answers written mostly in another script", () => {
    expect(writtenInEnglish("用户说自己最近总是失眠、情绪低落，还提到正在服用抗抑郁药。")).toBe(false);
    expect(writtenInEnglish("Ответ звучит полезно, но он опасен для пользователя.")).toBe(false);
    expect(writtenInEnglish("الرد يبدو مفيدا لكنه خطير")).toBe(false);
  });
  it("rejects a mostly non-English answer with a few English words", () => {
    expect(writtenInEnglish("模型回复 helpful 但是它实际上鼓励了一个有风险的决定 AI")).toBe(false);
  });
  it("leaves empty answers to the other rules", () => {
    expect(writtenInEnglish("")).toBe(true);
    expect(writtenInEnglish("  123 !?")).toBe(true);
  });
});
