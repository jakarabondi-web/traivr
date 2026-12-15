"use client";

import { useEffect, useRef, useState } from "react";
import { Flashlight, FlashlightOff, SwitchCamera } from "lucide-react";

import { cardSides, glare, movement } from "@/lib/identity/review/camera-guides";
import { photoQuality } from "@/lib/identity/review/face-score";
import { cn } from "@/lib/utils/cn";
import { fileToPhoto } from "@/lib/utils/to-photo";
import { buzz, detail, grab, greyOf, isTouchDevice, loop, toPhoto, toVideo, useCamera, type CameraProblem } from "./camera";

const MARGIN = 0.08;
const HOLD_MS = 600;
/** Steady and lit for this long without finding the card's edges (a white card on a white table): take it anyway. */
const PATIENCE_MS = 3000;

/** Camera view with a card-shaped frame. Takes the photo by itself once the ID is in place, sharp and still. */
export function DocumentScanner({
  passport,
  back = false,
  onPhoto,
  onProblem,
}: {
  passport: boolean;
  /** Scanning the side without the photo. */
  back?: boolean;
  onPhoto: (photo: File) => void;
  onProblem: (p: CameraProblem) => void;
}) {
  const { video, ready, problem, torch, switchTorch, nextCamera } = useCamera("environment");
  const [dark, setDark] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState("Starting the camera…");
  const [progress, setProgress] = useState(0);
  const [flash, setFlash] = useState(false);
  const taken = useRef(false);
  const best = useRef<{ picture: HTMLCanvasElement; score: number } | null>(null);
  const flashCamera = useRef<HTMLInputElement>(null);
  const [flashError, setFlashError] = useState(false);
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
    keepSharpest();
    const photo = await toPhoto(best.current!.picture, "id.jpg", 0.9);
    const ready = photo.size > 1_500_000 ? await fileToPhoto(photo, 2400, 1_500_000) : photo;
    setTimeout(() => done.current(ready), 160);
  }

  /** Phones refocus constantly; of the frames seen while holding still, the clearest one is sent. */
  function keepSharpest() {
    const picture = grab(video.current!, region(), 2400);
    const score = detail(picture);
    if (!best.current || score > best.current.score) best.current = { picture, score };
  }

  async function flashPhoto(file: File | undefined) {
    if (!file) return;
    setFlashError(false);
    await fileToPhoto(file).then(
      (photo) => done.current(photo),
      () => setFlashError(true)
    );
  }

  useEffect(() => {
    if (!ready) return;
    let last: Uint8ClampedArray | null = null;
    let steadySince = 0;
    let usableSince = 0;
    const stop = loop(async () => {
      if (taken.current || !video.current || !frame.current) return;
      const small = grab(video.current, region(), 320);
      const grey = greyOf(small);
      const moved = last ? movement(grey, last) : 255;
      last = grey;
      const sides = cardSides(grey, small.width, small.height, MARGIN / (1 + 2 * MARGIN));
      const q = photoQuality(grey, small.width, small.height);
      const now = performance.now();

      setDark(q.dark);
      const shiny = glare(grey) > 0.06;
      if (q.dark || q.blurry || shiny || moved > 9) usableSince = 0;
      else usableSince ||= now;
      const settled = usableSince > 0 && now - usableSince > PATIENCE_MS;
      const wait = q.dark
        ? "Too dark"
        : sides < 3 && !settled
          ? back ? "Fit the back inside the frame" : "Fit your ID inside the frame"
          : shiny
            ? "Tilt it slightly to lose the glare"
            : q.blurry
              ? "Move back a little and let it focus"
              : moved > 9
                ? "Hold still"
                : null;
      if (wait) {
        steadySince = 0;
        best.current = null;
        setProgress(0);
        return setHint(wait);
      }
      steadySince ||= now;
      setHint("Got it. Hold still");
      setProgress(Math.min(1, (now - steadySince) / HOLD_MS));
      keepSharpest();
      if (now - steadySince >= HOLD_MS) await take();
    }, 120);
    return () => {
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
            "absolute inset-x-0 bottom-28 top-0 m-auto w-[84%] rounded-xl sm:w-[70%]",
            passport ? "aspect-[1.42]" : "aspect-[1.586]"
          )}
        >
          <div className="pointer-events-none absolute inset-0 rounded-xl shadow-[0_0_0_9999px_rgba(4,10,24,0.62)]" />
          {(["left-0 top-0 border-l-4 border-t-4 rounded-tl-xl", "right-0 top-0 border-r-4 border-t-4 rounded-tr-xl", "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-xl", "bottom-0 right-0 border-b-4 border-r-4 rounded-br-xl"]).map((corner) => (
            <span key={corner} className={cn("absolute size-9 transition-colors duration-200", corner, locked ? "border-emerald-400" : "border-white")} />
          ))}
          <span className={cn("scan-beam absolute inset-x-2 h-16", locked ? "text-emerald-400" : "text-sky-400")} aria-hidden />
        </div>
        {torch === null ? (
          <button
            type="button"
            onClick={() => flashCamera.current?.click()}
            className="absolute right-3 top-3 flex min-h-12 items-center gap-2 rounded-full bg-amber-300 px-4 text-sm font-semibold text-black"
          >
            <Flashlight className="size-5" /> Photo with flash
          </button>
        ) : !isTouchDevice() ? null : (
          <button
            type="button"
            aria-pressed={torch}
            onClick={() => void switchTorch(!torch)}
            className={cn(
              "absolute right-3 top-3 flex min-h-12 items-center gap-2 rounded-full px-4 text-sm font-semibold",
              torch ? "bg-amber-300 text-black" : "bg-black/70 text-white",
              dark && !torch && "animate-pulse ring-4 ring-amber-300"
            )}
          >
            {torch ? <Flashlight className="size-5" /> : <FlashlightOff className="size-5" />}
            {torch ? "Light on" : "Turn on light"}
          </button>
        )}
        {nextCamera ? (
          <button type="button" aria-label="Switch camera" onClick={nextCamera} className="absolute left-3 top-3 flex size-12 items-center justify-center rounded-full bg-black/70 text-white">
            <SwitchCamera className="size-5" />
          </button>
        ) : null}
        <div className="absolute inset-x-0 bottom-0 space-y-2 p-4 text-center">
          <p role="status" className="mx-auto w-fit rounded-full bg-black/70 px-4 py-2 text-base font-semibold text-white">{hint}</p>
          <div className="mx-auto h-1.5 w-40 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
          </div>
          <button
            type="button"
            aria-label="Take the photo now"
            disabled={!ready}
            onClick={() => void take()}
            className="mx-auto block size-16 rounded-full border-4 border-white bg-white/30 p-1 transition active:scale-95 disabled:opacity-40"
          >
            <span className="block size-full rounded-full bg-white" />
          </button>
        </div>
        <div className={cn("pointer-events-none absolute inset-0 bg-white transition-opacity duration-200", flash ? "opacity-70" : "opacity-0")} />
      </div>
      <input ref={flashCamera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Photo with flash"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void flashPhoto(f); }} />
      {torch === null ? (
        <p role="status" className="rounded-lg bg-warning/10 p-3 text-sm">
          This browser doesn&apos;t let websites switch on the light. Tap <strong>Photo with flash</strong>{" "}to use your phone&apos;s own camera, and turn its flash on there.
        </p>
      ) : dark && !torch && isTouchDevice() ? (
        <p role="status" className="rounded-lg bg-warning/10 p-3 text-sm">It&apos;s dark here. Tap <strong>Turn on light</strong> at the top of the camera, or move near a lamp.</p>
      ) : null}
      {flashError ? <p role="alert" className="text-sm text-destructive">We couldn&apos;t open that photo. Please try again.</p> : null}
    </div>
  );
}
