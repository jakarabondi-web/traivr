"use client";

import { useEffect, useRef } from "react";

import { drawRotated, loadPhoto } from "@/lib/identity/review/compare-faces";
import { cn } from "@/lib/utils/cn";
import type { ScannedDetails } from "@/server/actions/identity-scan";

const LABEL = { name: "Name", number: "ID number", expires: "Expiry" } as const;

/** The captured ID with a beam while it is read, then a box lighting up on each detail that was found. */
export function DocumentReading({ photoUrl, result }: { photoUrl: string; result: ScannedDetails | null }) {
  const holder = useRef<HTMLDivElement>(null);
  const rotation = result?.rotation ?? 0;

  useEffect(() => {
    let live = true;
    void loadPhoto(photoUrl).then((img) => {
      if (!live) return;
      const canvas = drawRotated(img, rotation, 1400);
      canvas.className = "block h-auto w-full";
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", "Your ID");
      holder.current?.replaceChildren(canvas);
    });
    return () => {
      live = false;
    };
  }, [photoUrl, rotation]);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <div ref={holder} className={cn("min-h-40 transition duration-300", result ? "" : "brightness-75")} />
      {result ? (
        result.boxes.map((b, i) => (
          <span
            key={b.field}
            className="scan-found absolute rounded-md border-2 border-emerald-400 bg-emerald-400/15"
            style={{
              left: `${(b.x - 0.008) * 100}%`,
              top: `${(b.y - 0.012) * 100}%`,
              width: `${(b.w + 0.016) * 100}%`,
              height: `${(b.h + 0.024) * 100}%`,
              animationDelay: `${i * 350}ms`,
            }}
          >
            <span className={cn("absolute whitespace-nowrap rounded bg-emerald-400 px-1.5 text-[11px] font-semibold leading-4 text-black", b.x + b.w > 0.8 ? "bottom-full right-0 mb-0.5" : "left-full top-1/2 ml-1.5 -translate-y-1/2")}>{LABEL[b.field]}</span>
          </span>
        ))
      ) : (
        <>
          <span className="scan-beam absolute inset-x-0 h-20 text-sky-400" aria-hidden />
          <p role="status" className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-full bg-black/70 px-4 py-2 text-sm font-semibold text-white">Reading your ID…</p>
        </>
      )}
    </div>
  );
}
