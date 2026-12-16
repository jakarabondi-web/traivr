import type { FaceAdvice } from "./face-score";
import type { NameMatch } from "./document-text";

/** What the automatic checks found. Kept only until a person decides. */
export type Precheck = {
  face: FaceAdvice | "unavailable";
  distance: number | null;
  documentRotation: number;
  documentFaces: number;
  selfieFaces: number;
  documentIssue: string | null;
  selfieIssue: string | null;
  name: NameMatch | "unreadable";
  missingNames: string[];
  numberSeen: boolean;
  expirySeen: boolean;
  noExpiry: boolean;
  /** The trainer was asked for better photos and sent these anyway. */
  sentAnyway: boolean;
  /** Live scans: were the head turns confirmed? Null for uploaded photos. */
  live: boolean | null;
  /** Face scanned live, but the ID came from a photo or file. Absent on older checks. */
  idUploaded?: boolean;
  /** The country couldn't be read, so a person has to choose it. */
  countryMissing?: boolean;
  /** The date read from the ID has passed. */
  expired?: boolean;
  /** An ID card sent without its back. */
  backMissing?: boolean;
};

export type Triage = "READY" | "LOOK" | "PROBLEM";

/** Short, plain reasons a submission needs a closer look. Empty means ready. */
export function concerns(p: Precheck): string[] {
  const out: string[] = [];
  if (p.face === "different") out.push("Faces look different");
  else if (p.face === "unclear") out.push("Face match unclear");
  else if (p.face === "unavailable") {
    out.push(p.documentFaces === 0 ? "No face found on ID" : p.selfieFaces === 0 ? "No face found in selfie" : "Faces not compared");
  }
  if (p.selfieFaces > 1) out.push("More than one person in selfie");
  if (p.name === "unreadable") out.push("ID text not readable");
  else if (p.name !== "match") out.push(p.name === "partial" ? "Only part of name found" : "Name not found on ID");
  if (p.name !== "unreadable" && !p.numberSeen) out.push("ID number not found in photo");
  if (p.name !== "unreadable" && !p.noExpiry && !p.expirySeen) out.push("Expiry date not found in photo");
  if (p.countryMissing) out.push("Issuing country not read");
  if (p.expired) out.push("ID may be out of date");
  if (p.documentIssue) out.push(`ID photo ${p.documentIssue}`);
  if (p.selfieIssue) out.push(`Selfie ${p.selfieIssue}`);
  if (p.live === false) out.push("Head turns not confirmed");
  else if (p.live !== true) out.push("Photos uploaded, not scanned live");
  if (p.idUploaded) out.push("ID photo uploaded, not scanned live");
  if (p.backMissing) out.push("Back of ID not sent");
  if (p.sentAnyway && out.length === 0) out.push("Sent after a photo warning");
  return out;
}

/**
 * Sorts the queue. "Faces look different" is only LOOK, never PROBLEM: the
 * comparison is wrong often enough, and unevenly enough, that it must not
 * brand someone before a person has looked.
 */
export function triageOf(p: Precheck, usedByVerifiedAccount: boolean): Triage {
  if (usedByVerifiedAccount) return "PROBLEM";
  return concerns(p).length === 0 ? "READY" : "LOOK";
}

const CONFUSABLE: Record<string, string> = { O: "0", Q: "0", D: "0", I: "1", L: "1", S: "5", B: "8", Z: "2", G: "6" };
const flatten = (s: string) =>
  s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[OQDILSBZG]/g, (c) => CONFUSABLE[c]!);

/** Is the number the trainer typed printed on the ID? Allows for characters a reader mixes up. */
export function numberAppears(number: string, text: string): boolean {
  const wanted = flatten(number);
  return wanted.length >= 5 && flatten(text).includes(wanted);
}
