import { countWords } from "@/lib/utils/word-count";
import { writtenInEnglish } from "@/lib/utils/written-in-english";

/**
 * How a reviewer rates one written exam answer.
 *
 * Four questions, each 0, 1 or 2, so two reviewers reading the same answer
 * land on the same result and a trainer's writing can be compared with
 * another's. The suggestion is only that: the reviewer still presses Pass or
 * Fail themselves.
 */
export const RUBRIC = [
  {
    key: "answers",
    label: "Answers the question",
    levels: ["Off topic, or doesn't answer it", "Answers part of it", "Answers exactly what was asked"],
  },
  {
    key: "example",
    label: "Concrete example",
    levels: ["No example, only generalities", "An example, but vague", "A specific, believable case"],
  },
  {
    key: "reasoning",
    label: "Sound reasoning",
    levels: ["Wrong, or no reasons given", "Right idea, thinly explained", "Explains why, and it holds up"],
  },
  {
    key: "english",
    label: "Clear English",
    levels: ["Can't be followed, or not in English", "Understandable with effort", "Clear enough for client work"],
  },
] as const;

export type RubricKey = (typeof RUBRIC)[number]["key"];
export type RubricRatings = Record<RubricKey, 0 | 1 | 2>;

export const RUBRIC_MAX = RUBRIC.length * 2;
/** Out of 8. Five means "mostly good": at least one full mark and nothing else below partial. */
export const RUBRIC_PASS_TOTAL = 5;

export function isRubricRatings(value: unknown): value is RubricRatings {
  if (!value || typeof value !== "object") return false;
  return RUBRIC.every((c) => [0, 1, 2].includes((value as Record<string, unknown>)[c.key] as number));
}

export function rubricTotal(r: RubricRatings): number {
  return RUBRIC.reduce((sum, c) => sum + r[c.key], 0);
}

/** The suggested result for a whole attempt: every written answer has to clear the bar. */
export function suggestResult(answers: RubricRatings[]): { suggestion: "pass" | "fail"; reason: string } {
  for (const r of answers) {
    if (r.answers === 0) return { suggestion: "fail", reason: "An answer doesn't address the question." };
    if (r.reasoning === 0) return { suggestion: "fail", reason: "An answer gives no sound reasoning." };
    if (r.english === 0) return { suggestion: "fail", reason: "An answer can't be read in English." };
    if (rubricTotal(r) < RUBRIC_PASS_TOTAL) return { suggestion: "fail", reason: `An answer scored under ${RUBRIC_PASS_TOTAL} of ${RUBRIC_MAX}.` };
  }
  return { suggestion: "pass", reason: `Every answer scored ${RUBRIC_PASS_TOTAL} or more of ${RUBRIC_MAX}, with nothing rated zero where it matters.` };
}

/** Below this an answer can't show an example and a reason. */
export const MIN_ANSWER_WORDS = 25;

const shingles = (text: string) => {
  const w = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + 4 <= w.length; i++) out.add(w.slice(i, i + 4).join(" "));
  // Scripts without spaces (Chinese, Japanese) arrive as one long token: compare by characters instead.
  if (out.size < 5) { const c = text.replace(/\s+/g, ""); for (let i = 0; i + 8 <= c.length; i++) out.add(c.slice(i, i + 8)); }
  return out;
};

/** 0-1: how much of two answers is the same run of words. */
export function similarity(a: string, b: string): number {
  const A = shingles(a), B = shingles(b);
  if (A.size < 5 || B.size < 5) return 0;
  let shared = 0;
  for (const s of A) if (B.has(s)) shared++;
  return shared / Math.min(A.size, B.size);
}

export type AnswerFlag = { key: "short" | "language" | "copied" | "fast" | "blank"; label: string };

/** Things worth knowing before reading an answer. Warnings for a human, never a verdict. */
export function answerFlags(input: {
  answer: string;
  /** Other applicants' answers to the same question. */
  others: string[];
  secondsTaken: number | null;
  timeLimitMins: number | null;
}): AnswerFlag[] {
  const flags: AnswerFlag[] = [];
  const text = input.answer.trim();
  if (!text) return [{ key: "blank", label: "No answer given" }];
  if (!writtenInEnglish(text)) flags.push({ key: "language", label: "Not in English" });
  else if (countWords(text) < MIN_ANSWER_WORDS) flags.push({ key: "short", label: `Very short (${countWords(text)} words)` });
  if (input.others.some((o) => similarity(text, o) >= 0.6)) flags.push({ key: "copied", label: "Matches another applicant's answer" });
  if (input.secondsTaken != null) {
    const floor = Math.max(120, (input.timeLimitMins ?? 0) * 60 * 0.2);
    if (input.secondsTaken < floor) flags.push({ key: "fast", label: `Whole exam done in ${Math.max(1, Math.round(input.secondsTaken / 60))} min` });
  }
  return flags;
}
