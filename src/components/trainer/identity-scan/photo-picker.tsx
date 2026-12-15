"use client";

import { useRef, useState } from "react";
import { Camera, Loader2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fileToPhoto, PHOTO_OR_PDF, UnreadableFile } from "@/lib/utils/to-photo";
import { cn } from "@/lib/utils/cn";
import { isTouchDevice } from "./camera";

/**
 * Take a photo with the phone's own camera app, or choose a file. The camera
 * app has its own flash and needs no site permission, so this also covers
 * dark rooms and blocked cameras.
 */
export function PhotoPicker({ facing, onPhoto, maxBytes }: { facing: "environment" | "user"; onPhoto: (photo: File) => void; maxBytes?: number }) {
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const touch = isTouchDevice();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(file: File | undefined) {
    if (!file || busy) return;
    setError(null);
    setBusy(true);
    try {
      onPhoto(await fileToPhoto(file, 2000, maxBytes));
    } catch (err) {
      setError(err instanceof UnreadableFile ? err.message : "We couldn't open that file. Try another one.");
    } finally {
      setBusy(false);
    }
  }
  const input = (ref: typeof files, label: string, extra: object) => (
    <input
      ref={ref} type="file" aria-label={label} className="sr-only" tabIndex={-1} {...extra}
      onChange={(e) => {
        const file = e.target.files?.[0];
        // Cleared so choosing the same file again still counts.
        e.target.value = "";
        void choose(file);
      }}
    />
  );

  return (
    <div
      className={cn("space-y-2 rounded-lg", over && "ring-2 ring-primary ring-offset-4")}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void choose(e.dataTransfer.files[0]); }}
    >
      {input(camera, "Take a photo", { accept: "image/*", capture: facing })}
      {input(files, "Upload a file", { accept: PHOTO_OR_PDF })}
      <div className={cn("grid gap-2", touch && "grid-cols-2")}>
        {touch ? (
          <Button type="button" variant="outline" className="h-12" disabled={busy} onClick={() => camera.current?.click()}>
            <Camera className="size-4" /> Take a photo
          </Button>
        ) : null}
        <Button type="button" variant="outline" className="h-12" disabled={busy} onClick={() => files.current?.click()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Upload a file
        </Button>
      </div>
      {touch ? null : <p className="text-center text-xs text-muted-foreground">You can also drop a photo or PDF here.</p>}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
