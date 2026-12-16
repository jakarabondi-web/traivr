"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { IdCheck } from "@/server/actions/identity-scan";
import type { IdPhotos } from "./id-scanner";
import { PhotoPicker } from "./photo-picker";

/** The same two photos without a camera in the page: for blocked or missing cameras. */
export function IdUpload({ check, checkFace, onDone }: { check: (photo: File) => Promise<IdCheck>; checkFace: (photo: File, note: string | null) => Promise<boolean>; onDone: (photos: IdPhotos) => void }) {
  const [front, setFront] = useState<{ file: File; check: IdCheck; face: boolean } | null>(null);
  const [state, setState] = useState<"front" | "checking" | "poor" | "back">("front");

  async function gotFront(file: File) {
    setState("checking");
    const result = await check(file);
    const face = result.number ? await checkFace(file, result.note).catch(() => true) : true;
    setFront({ file, check: result, face });
    if (!result.number || result.expiredOn || !face) return setState("poor");
    next(file, result, face);
  }
  function next(file: File, result: IdCheck, face: boolean) {
    if (result.passport) return onDone({ front: file, scanned: false, check: result, back: null, face });
    setState("back");
  }
  const done = (back: File | null) => front && onDone({ front: front.file, scanned: false, check: front.check, back, face: front.face });

  if (state === "checking") {
    return <p role="status" className="flex items-center justify-center gap-2 p-8 text-sm"><Loader2 className="size-5 animate-spin" /> Checking your photo…</p>;
  }
  return (
    <div className="space-y-3">
      <p className="font-medium">{state === "back" ? "Now the back of your ID" : "Photo of the front of your ID"}</p>
      {state === "poor" && front ? (
        <div role="alert" className="space-y-2 rounded-lg bg-warning/10 p-3 text-sm">
          <p>{front.check.expiredOn ? "This ID looks out of date. Use one that is still valid." : front.check.number && !front.face ? "We couldn't see the photo on your ID. Use a picture of the side with your photo, without reflections." : "We couldn't read that one clearly. Try a sharper photo with no reflections, showing all four corners."}</p>
          <Button type="button" variant="outline" onClick={() => next(front.file, front.check, false)}>Use it anyway</Button>
        </div>
      ) : null}
      <PhotoPicker key={state} facing="environment" maxBytes={state === "back" ? 700_000 : 1_500_000} onPhoto={(f) => (state === "back" ? done(f) : void gotFront(f))} />
      {state === "back" ? <button type="button" onClick={() => done(null)} className="block min-h-10 w-full text-center text-sm text-muted-foreground underline">There&apos;s nothing on the back</button> : null}
    </div>
  );
}
