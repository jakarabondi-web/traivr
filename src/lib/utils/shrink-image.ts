/**
 * Re-encodes a photo as a JPEG small enough to upload. Phone photos run to
 * several MB, past what a server action accepts; this also drops embedded
 * GPS data. Throws if the browser can't read the file.
 */
export async function shrinkImage(file: File, maxEdge = 1800, maxBytes = 1_500_000): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  for (const quality of [0.88, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (!blob) break;
    if (blob.size <= maxBytes || quality === 0.6) return new File([blob], "photo.jpg", { type: "image/jpeg" });
  }
  throw new Error("Could not process image");
}
