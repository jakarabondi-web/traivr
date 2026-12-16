import { shrinkImage } from "@/lib/utils/shrink-image";

/** What file pickers offer. iPhones turn HEIC into JPEG by themselves when JPEG is asked for. */
export const PHOTO_OR_PDF = "image/jpeg,image/png,image/webp,application/pdf";

export class UnreadableFile extends Error {}

/** Turns whatever someone picked into a JPEG small enough to send. A PDF becomes a picture of its first page. */
export async function fileToPhoto(file: File, maxEdge = 2000, maxBytes = 1_400_000): Promise<File> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const page = await firstPage(file).catch((err) => {
      throw new UnreadableFile(
        err instanceof Error && err.name === "PasswordException"
          ? "That PDF has a password. Save a copy without one, or take a photo instead."
          : "We couldn't open that PDF. Take a photo instead."
      );
    });
    return shrinkImage(page, maxEdge, maxBytes);
  }
  return shrinkImage(file, maxEdge, maxBytes).catch(() => {
    throw new UnreadableFile("We couldn't open that file. Choose a JPEG, PNG or PDF.");
  });
}

async function firstPage(file: File): Promise<File> {
  // The legacy build, because older phones lack what the modern one needs.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  // The version keeps a browser from pairing this with a worker it cached earlier.
  pdfjs.GlobalWorkerOptions.workerSrc = `/vendor/identity/pdf/pdf.worker.min.mjs?v=${pdfjs.version}`;
  const job = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const page = await (await job.promise).getPage(1);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, 2400 / Math.max(size.width, size.height)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!blob) throw new Error("no picture");
    return new File([blob], "page.png", { type: "image/png" });
  } finally {
    await job.destroy();
  }
}
