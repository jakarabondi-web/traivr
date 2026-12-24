/**
 * Is this written answer in English, as far as script can tell?
 *
 * Reviewers grade written answers by reading them, and client work is in
 * English, so an answer mostly in another writing system can't be judged.
 * This looks only at letters: accented Latin (names, loanwords) and a quoted
 * foreign word or two pass; an answer that is mostly Chinese, Arabic,
 * Cyrillic and so on does not. It can't tell English from French — a human
 * reviewer still decides quality.
 */
export function writtenInEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return true; // empty or symbols only: other rules decide
  const latin = letters.filter((c) => /\p{Script=Latin}/u.test(c)).length;
  return latin / letters.length >= 0.7;
}

export const ENGLISH_ONLY_MESSAGE = "Please write your answers in English. Our reviewers read them in English, and most projects are in English.";
