"use client";

/* eslint-disable @next/next/no-img-element -- in-memory crops, never a served URL */

import { useState } from "react";

import { Button } from "@/components/ui/button";

type Mode = "side" | "slide" | "blend";
const MODES: Array<[Mode, string]> = [
  ["side", "Side by side"],
  ["slide", "Slide"],
  ["blend", "Blend"],
];

/** The two faces at the same size with the eyes lined up. */
export function FaceCompare({ documentFace, selfieFace }: { documentFace: string; selfieFace: string }) {
  const [mode, setMode] = useState<Mode>("side");
  const [amount, setAmount] = useState(50);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {MODES.map(([key, label]) => (
          <Button key={key} type="button" size="sm" variant={mode === key ? "default" : "outline"} aria-pressed={mode === key} onClick={() => setMode(key)}>
            {label}
          </Button>
        ))}
      </div>

      {mode === "side" ? (
        <div className="mx-auto grid max-w-xl grid-cols-2 gap-2">
          <figure>
            <img src={documentFace} alt="Face on the ID" className="w-full rounded-md border border-border" />
            <figcaption className="mt-1 text-xs text-muted-foreground">ID</figcaption>
          </figure>
          <figure>
            <img src={selfieFace} alt="Face in the selfie" className="w-full rounded-md border border-border" />
            <figcaption className="mt-1 text-xs text-muted-foreground">Selfie</figcaption>
          </figure>
        </div>
      ) : (
        <div className="mx-auto max-w-72 space-y-2">
          <div className="relative overflow-hidden rounded-md border border-border">
            <img src={selfieFace} alt="Face in the selfie" className="w-full" />
            <img
              src={documentFace}
              alt="Face on the ID, laid over the selfie"
              className="absolute inset-0 size-full"
              style={mode === "slide" ? { clipPath: `inset(0 ${100 - amount}% 0 0)` } : { opacity: amount / 100 }}
            />
            {mode === "slide" ? (
              <span className="absolute inset-y-0 w-0.5 bg-primary" style={{ left: `${amount}%` }} />
            ) : null}
          </div>
          <label className="block text-xs text-muted-foreground">
            <span className="flex justify-between">
              <span>{mode === "slide" ? "ID on the left" : "Selfie"}</span>
              <span>{mode === "slide" ? "Selfie on the right" : "ID"}</span>
            </span>
            <input type="range" min={0} max={100} value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="h-8 w-full accent-[var(--primary)]" aria-label="Compare the two faces" />
          </label>
        </div>
      )}
    </div>
  );
}
