"use client";

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cardSides, glare, movement } from "@/lib/identity/review/camera-guides";
import { photoQuality } from "@/lib/identity/review/face-score";
import { cn } from "@/lib/utils/cn";
import { buzz, grab, greyOf, loop, toPhoto, toVideo, useCamera, type CameraProblem } from "./camera";

const MARGIN = 0.08;
const HOLD_MS = 900;

/** Camera view with a card-shaped frame. Takes the photo by itself once the ID is in place, sharp and still. */
export function DocumentScanner({
  passport,
  onPhoto,
  onProblem,
}: {
  passport: boolean;
  onPhoto: (photo: File) => void;
  onProblem: (p: CameraProblem) => void;
}) {
  const { video, ready, problem } = useCamera("environment");
  const frame = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState("Starting the camera…");
  const [progress, setProgress] = useState(0);
  const [manual, setManual] = useState(false);
  const [flash, setFlash] = useState(false);
  const taken = useRef(false);
  const done = useRef(onPhoto);

  useEffect(() => {
    done.current = onPhoto;
  }, [onPhoto]);
  useEffect(() => {
    if (problem) onProblem(problem);
  }, [problem, onProblem]);

  function region() {
    const v = video.current!;
    const f = frame.current!;
    const mx = f.offsetWidth * MARGIN;
    const my = f.offsetHeight * MARGIN;
    return toVideo(v, { x: f.offsetLeft - mx, y: f.offsetTop - my, w: f.offsetWidth + 2 * mx, h: f.offsetHeight + 2 * my });
  }

  async function take() {
    if (taken.current || !video.current || !frame.current) return;
    taken.current = true;
    buzz();
    setFlash(true);
    const photo = await toPhoto(grab(video.current, region(), 2000), "id.jpg", 0.92);
    setTimeout(() => done.current(photo), 260);
  }

  useEffect(() => {
    if (!ready) return;
    let last: Uint8ClampedArray | null = null;
    let steadySince = 0;
    const offer = setTimeout(() => setManual(true), 5000);
    const stop = loop(async () => {
      if (taken.current || !video.current || !frame.current) return;
      const small = grab(video.current, region(), 320);
      const grey = greyOf(small);
      const moved = last ? movement(grey, last) : 255;
      last = grey;
      const sides = cardSides(grey, small.width, small.height, MARGIN / (1 + 2 * MARGIN));
      const q = photoQuality(grey, small.width, small.height);
      const now = performance.now();

      const wait = q.dark
        ? "Find more light"
        : sides < 3
          ? "Fit your ID inside the frame"
          : glare(grey) > 0.06
            ? "Tilt it slightly to lose the glare"
            : q.blurry
              ? "Move back a little and let it focus"
              : moved > 9
                ? "Hold still"
                : null;
      if (wait) {
        steadySince = 0;
        setProgress(0);
        return setHint(wait);
      }
      steadySince ||= now;
      setHint("Got it. Hold still");
      setProgress(Math.min(1, (now - steadySince) / HOLD_MS));
      if (now - steadySince >= HOLD_MS) await take();
    }, 120);
    return () => {
      clearTimeout(offer);
      stop();
    };
    // `region` and `take` only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const locked = progress > 0 || flash;
  return (
    <div className="space-y-3">
      <div className="relative aspect-[3/4] max-h-[70vh] w-full overflow-hidden rounded-2xl bg-black sm:aspect-[4/3]">
        <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" aria-label="Camera view" />
        <div
          ref={frame}
          className={cn(
            // Centred with margins, not a transform: the capture reads its offsets.
            "absolute inset-0 m-auto w-[84%] rounded-xl sm:w-[70%]",
            passport ? "aspect-[1.42]" : "aspect-[1.586]"
          )}
        >
          <div className="pointer-events-none absolute inset-0 rounded-xl shadow-[0_0_0_9999px_rgba(4,10,24,0.62)]" />
          {(["left-0 top-0 border-l-4 border-t-4 rounded-tl-xl", "right-0 top-0 border-r-4 border-t-4 rounded-tr-xl", "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-xl", "bottom-0 right-0 border-b-4 border-r-4 rounded-br-xl"]).map((corner) => (
            <span key={corner} className={cn("absolute size-9 transition-colors duration-200", corner, locked ? "border-emerald-400" : "border-white")} />
          ))}
          <span className={cn("scan-beam absolute inset-x-2 h-16", locked ? "text-emerald-400" : "text-sky-400")} aria-hidden />
        </div>
        <div className="absolute inset-x-0 bottom-0 space-y-2 p-4 text-center">
          <p role="status" className="mx-auto w-fit rounded-full bg-black/70 px-4 py-2 text-base font-semibold text-white">{hint}</p>
          <div className="mx-auto h-1.5 w-40 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
        <div className={cn("pointer-events-none absolute inset-0 bg-white transition-opacity duration-200", flash ? "opacity-70" : "opacity-0")} />
      </div>
      {manual ? (
        <Button type="button" variant="outline" className="w-full" onClick={() => void take()}>
          <Camera className="size-4" /> Take the photo myself
        </Button>
      ) : null}
    </div>
  );
}
