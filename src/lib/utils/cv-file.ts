export const CV_MAX_BYTES = 3 * 1024 * 1024;
export const CV_ACCEPT = ".pdf,.doc,.docx";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** What a CV really is, read from its first bytes rather than its name. Null when it isn't a PDF or Word file. */
export function cvType(bytes: Uint8Array, name: string): { contentType: string; extension: string } | null {
  const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  if (starts(0x25, 0x50, 0x44, 0x46)) return { contentType: "application/pdf", extension: "pdf" };
  if (starts(0x50, 0x4b, 0x03, 0x04) && /\.docx$/i.test(name) && Buffer.from(bytes).includes("word/")) return { contentType: DOCX, extension: "docx" };
  if (starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1) && /\.doc$/i.test(name)) return { contentType: "application/msword", extension: "doc" };
  return null;
}

/** A name that is safe to show and to download as. */
export function cvName(name: string, extension: string): string {
  const base = name.replace(/\.[^.]*$/, "").normalize("NFKD").replace(/[^\w .-]/g, "").trim().slice(0, 80) || "CV";
  return `${base}.${extension}`;
}
