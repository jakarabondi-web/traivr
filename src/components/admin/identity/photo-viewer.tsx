"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCw, Sun, ZoomIn, ZoomOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { drawRotated } from "@/lib/identity/review/compare-faces";

/** One photo with zoom, rotate and brighten. Scroll or drag to move around it. */
export function PhotoViewer({
  photo,
  label,
  startRotation = 0,
}: {
  photo: HTMLImageElement;
  label: string;
  startRotation?: number;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [turn, setTurn] = useState(0);
  const [bright, setBright] = useState(false);
  const rotation = (startRotation + turn) % 360;

  useEffect(() => {
    const canvas = drawRotated(photo, rotation, 2400);
    canvas.className = "block h-auto w-full";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    holder.current?.replaceChildren(canvas);
  }, [photo, rotation, label]);

  return (
    <div className="space-y-2">
      <div className="max-h-[60vh] overflow-auto rounded-md border border-border bg-muted" tabIndex={0} aria-label={`${label}, scrollable`}>
        <div
          ref={holder}
          style={{ width: `${zoom * 100}%`, filter: bright ? "brightness(1.5) contrast(1.15)" : undefined }}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.75))}>
          <ZoomOut className="size-4" />
        </Button>
        <Button type="button" size="sm" variant="outline" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom((z) => Math.min(4, z + 0.75))}>
          <ZoomIn className="size-4" />
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setTurn((t) => t + 90)}>
          <RotateCw className="size-4" /> Rotate
        </Button>
        <Button type="button" size="sm" variant="outline" aria-pressed={bright} onClick={() => setBright((b) => !b)}>
          <Sun className="size-4" /> {bright ? "Normal" : "Brighten"}
        </Button>
      </div>
    </div>
  );
}
