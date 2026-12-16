import { describe, expect, it } from "vitest";

import { cvName, cvType } from "@/lib/utils/cv-file";

const bytes = (...parts: (string | number[])[]) => Buffer.concat(parts.map((p) => Buffer.from(p as string)));

describe("cvType", () => {
  it("goes by what the file is, not what it's called", () => {
    expect(cvType(bytes("%PDF-1.7 ..."), "me.pdf")?.extension).toBe("pdf");
    expect(cvType(bytes("%PDF-1.7 ..."), "me.exe")?.extension).toBe("pdf");
    expect(cvType(bytes([0x50, 0x4b, 3, 4], "word/document.xml"), "me.docx")?.extension).toBe("docx");
    expect(cvType(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), "me.doc")?.extension).toBe("doc");
  });
  it("refuses anything else", () => {
    expect(cvType(bytes("<html><script>"), "me.pdf")).toBeNull();
    expect(cvType(bytes([0x50, 0x4b, 3, 4], "payload.js"), "me.docx")).toBeNull();
    expect(cvType(bytes([0x50, 0x4b, 3, 4], "word/"), "me.zip")).toBeNull();
    expect(cvType(bytes("MZ"), "me.doc")).toBeNull();
  });
});

describe("cvName", () => {
  it("is always safe to put in a download header", () => {
    expect(cvName('a"b\r\nc.pdf', "pdf")).toBe("abc.pdf");
    expect(cvName("Wanjikũ CV.final.docx", "docx")).toBe("Wanjiku CV.final.docx");
    expect(cvName("???.pdf", "pdf")).toBe("CV.pdf");
  });
});
