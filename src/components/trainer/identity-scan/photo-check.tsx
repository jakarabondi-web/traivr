"use client";

/* eslint-disable @next/next/no-img-element -- local preview, nothing is uploaded yet */

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

/** A warning if the photo is poor, before anyone waits for a reviewer. Null while checking or when fine. */
export function usePhotoWarning(url: string | null): string | null {
  const [found, setFound] = useState<{ url: string; text: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    void (async () => {
      const { loadPhoto, measureQuality } = await import("@/lib/identity/review/compare-faces");
      const q = measureQuality(await loadPhoto(url));
      const text = q.blurry ? "This photo looks blurry." : q.dark ? "This photo is dark." : q.bright ? "This photo is too bright." : null;
      if (live && text) setFound({ url, text });
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [url]);
  return found && found.url === url ? found.text : null;
}

/** Shows a photo back so it can be kept or retaken. */
export function PhotoCheck({ url, label, onKeep, onRetake }: { url: string; label: string; onKeep: () => void; onRetake: () => void }) {
  const warning = usePhotoWarning(url);
  return (
    <div className="space-y-4">
      <img src={url} alt={label} className="max-h-[55vh] w-full rounded-2xl border border-border bg-muted object-contain" />
      {warning ? <p role="status" className="rounded-lg bg-warning/10 p-3 text-sm">{warning} Taking it again will avoid a delay.</p> : <p className="text-sm text-muted-foreground">Is everything sharp and easy to read?</p>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-12" onClick={onRetake}>Retake</Button>
        <Button type="button" variant="violet" className="h-12 flex-1" onClick={onKeep}>Use this photo</Button>
      </div>
    </div>
  );
}
