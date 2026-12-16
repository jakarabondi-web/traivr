"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

import { isTouchDevice } from "./camera";

/** Full screen on a phone, so the camera is all there is to look at. A large panel on a computer. */
export function CameraStage({ title, tall = false, onClose, children }: { title: string; /** Upright on a computer too, for a face. */ tall?: boolean; onClose: () => void; children: ReactNode }) {
  const phone = isTouchDevice();
  useEffect(() => {
    if (!phone) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [phone]);

  return (
    <div className={phone ? "fixed inset-0 z-[100] flex h-dvh flex-col bg-black" : `relative mx-auto flex w-full flex-col overflow-hidden rounded-2xl bg-black ${tall ? "aspect-[3/4] max-w-md" : "aspect-[4/3]"}`}>
      <header className="relative z-10 flex shrink-0 items-center gap-2 bg-black px-2 py-1 pt-[max(0.25rem,env(safe-area-inset-top))] text-white">
        <button type="button" aria-label="Close the camera" onClick={onClose} className="flex size-12 items-center justify-center rounded-full">
          <X className="size-6" />
        </button>
        <h2 className="flex-1 pr-12 text-center text-base font-semibold">{title}</h2>
      </header>
      <div className="relative min-h-0 flex-1">{children}</div>
    </div>
  );
}
