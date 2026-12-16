"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CreditCard, Flashlight, FlashlightOff, ImageUp, Loader2, SwitchCamera } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cardSides, movement } from "@/lib/identity/review/camera-guides";
import { cn } from "@/lib/utils/cn";
import { fileToPhoto, PHOTO_OR_PDF, UnreadableFile } from "@/lib/utils/to-photo";
import type { IdCheck } from "@/server/actions/identity-scan";
import { buzz, detail, grab, greyOf, isTouchDevice, loop, toPhoto, toVideo, useCamera, type CameraProblem } from "./camera";
import { CameraStage } from "./camera-stage";

export type IdPhotos = { front: File; scanned: boolean; check: IdCheck; back: File | null; /** False when no portrait was found and they chose to carry on. */ face: boolean };
export type ScanNote = { what: "id-read" | "id-tapped" | "id-kept-anyway" | "id-upload" | "stuck"; detail?: string; seconds?: number; looks?: number; camera?: string };

/** Space kept around the guide, so a card slightly outside it is still whole. */
const MARGIN = 0.1;
/** Still for this long is still enough to look. */
const STEADY_MS = 180;
/** Width of the picture sent for a look. Small enough to send fast on mobile data; the reader loses nothing. */
const LOOK_PX = 1400;
/** Never held still: look anyway this often. */
const IMPATIENT_MS = 1500;
/** With no card edges seen (pale card, pale table), wait this long and look anyway. */
const PATIENCE_MS = 700;
/** After this many looks without success, ask for a tap instead of trying for ever. */
const MAX_LOOKS = 12;

/** Most of the print matches: the same side again, not the back. */
const sameSide = (a: IdCheck, b: IdCheck) => b.marks.filter((m) => a.marks.includes(m)).length > Math.max(1, b.marks.length * 0.4);

type Phase = "front" | "checking" | "feedback" | "tick" | "flip" | "back" | "noface";
type Held = { file: File; url: string; scanned: boolean; check: IdCheck };

/** What to say about a photo that couldn't be used straight away: one thing to fix. */
function advice(c: IdCheck): { title: string; text: string } {
  if (c.expiredOn) {
    const on = new Date(`${c.expiredOn}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    return { title: "This ID looks out of date", text: `We read ${on} as its expiry date. Use an ID that is still valid.` };
  }
  if (c.lines === 0) return { title: "We couldn't see an ID", text: "Show the side with your photo, with all four corners in the frame." };
  return { title: "We couldn't read it clearly", text: "Move to better light, keep reflections off the card and hold still." };
}

/**
 * Photographs both sides of an ID with one open camera. While the ID is being
 * lined up, frames are read in the background; the first readable one is
 * taken and the scan moves on by itself. A tap takes the photo at any time.
 */
export function IdScanner({
  check,
  checkFace,
  onDone,
  onProblem,
  onClose,
  onNote,
}: {
  check: (photo: File) => Promise<IdCheck>;
  /** Whether the portrait on the front can be found. Asked in the background. */
  checkFace: (photo: File, note: string | null) => Promise<boolean>;
  onDone: (photos: IdPhotos) => void;
  onProblem: (p: CameraProblem) => void;
  onClose: () => void;
  onNote: (n: ScanNote) => void;
}) {
  const { video, ready, problem, torch, switchTorch, nextCamera } = useCamera("environment");
  const touch = isTouchDevice();
  const frame = useRef<HTMLDivElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const flashCamera = useRef<HTMLInputElement>(null);
  const [phase, setPhaseState] = useState<Phase>("front");
  const phaseNow = useRef<Phase>("front");
  const [hint, setHint] = useState("");
  const [seen, setSeen] = useState(false);
  const [side, setSide] = useState<"front" | "back">("front");
  const [held, setHeld] = useState<Held | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const front = useRef<Held | null>(null);
  const best = useRef<{ picture: HTMLCanvasElement; score: number } | null>(null);
  const began = useRef(0);
  const looks = useRef(0);
  const live = useRef(true);
  /** The answer about the portrait, on its way while the ID is turned over. */
  const portrait = useRef<Promise<boolean>>(Promise.resolve(true));
  /** The back, once taken, so redoing the front doesn't ask for it twice. */
  const backTaken = useRef<{ file: File | null } | null>(null);
  const cb = useRef({ check, checkFace, onDone, onNote });

  useEffect(() => {
    cb.current = { check, checkFace, onDone, onNote };
  });
  useEffect(() => {
    live.current = true;
    began.current = performance.now();
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (problem) onProblem(problem);
  }, [problem, onProblem]);
  const heldUrl = held?.url;
  useEffect(() => () => { if (heldUrl) URL.revokeObjectURL(heldUrl); }, [heldUrl]);

  const setPhase = useCallback((p: Phase) => {
    phaseNow.current = p;
    best.current = null;
    setSeen(false);
    setHint("");
    setPhaseState(p);
  }, []);

  const note = useCallback((what: ScanNote["what"], detailText?: string) => {
    const v = video.current;
    cb.current.onNote({
      what,
      detail: detailText,
      seconds: Math.round((performance.now() - began.current) / 100) / 10,
      looks: looks.current,
      ...(v?.videoWidth ? { camera: `${v.videoWidth}x${v.videoHeight}` } : {}),
    });
  }, [video]);

  /** On a phone, the guide and a little around it. On a computer the card is held up in the hand, so all of the picture. */
  const region = useCallback(() => {
    const v = video.current!;
    if (!touch) return { x: 0, y: 0, w: v.videoWidth, h: v.videoHeight };
    const f = frame.current!;
    const mx = f.offsetWidth * MARGIN;
    const my = f.offsetHeight * MARGIN * 1.6;
    return toVideo(v, { x: f.offsetLeft - mx, y: f.offsetTop - my, w: f.offsetWidth + 2 * mx, h: f.offsetHeight + 2 * my });
  }, [touch, video]);

  const finish = useCallback(async (back: File | null, anyway = false) => {
    const f = front.current!;
    backTaken.current = { file: back };
    // Usually answered long before this; never waits long.
    const face = anyway ? false : await Promise.race([portrait.current, new Promise<boolean>((yes) => setTimeout(() => yes(true), 6000))]);
    if (!live.current) return;
    if (!face && !anyway) {
      phaseNow.current = "noface";
      return setPhaseState("noface");
    }
    cb.current.onDone({ front: f.file, scanned: f.scanned, check: f.check, back, face });
  }, []);

  /** A moment of "got it", then the next side. */
  const acceptFront = useCallback((h: Held) => {
    front.current = h;
    portrait.current = cb.current.checkFace(h.file, h.check.note).catch(() => true);
    buzz();
    setPhase("tick");
    setTimeout(() => {
      if (!live.current) return;
      if (h.check.passport || backTaken.current) return void finish(backTaken.current?.file ?? null);
      setSide("back");
      setPhase("flip");
      setTimeout(() => {
        if (live.current && phaseNow.current === "flip") setPhase("back");
      }, 1500);
    }, 650);
  }, [finish, setPhase]);

  const acceptBack = useCallback(async (file: File) => {
    buzz();
    setPhase("tick");
    const small = await fileToPhoto(file, 1600, 700_000);
    setTimeout(() => {
      if (live.current) void finish(small);
    }, 600);
  }, [finish, setPhase]);

  /** A photo someone chose to take or upload: check it once, and only speak up if something is wrong. */
  const takeChosen = useCallback(async (file: File, scanned: boolean) => {
    const back = front.current !== null;
    const url = URL.createObjectURL(file);
    const pending: Held = { file, url, scanned, check: { good: false, number: false, expiry: false, expiredOn: null, lines: 0, passport: false, marks: [], note: null } };
    setHeld(pending);
    setPhase("checking");
    const result = await cb.current.check(file);
    if (!live.current || phaseNow.current !== "checking") return;
    const h = { ...pending, check: result };
    setHeld(h);
    if (back) return sameSide(front.current!.check, result) ? setPhase("feedback") : acceptBack(file);
    // The number is what matters; a missing date is left for the reviewer.
    if (result.good || (result.number && !result.expiredOn)) return acceptFront(h);
    setPhase("feedback");
  }, [acceptBack, acceptFront, setPhase]);

  async function tap() {
    if (!video.current || !ready || (phase !== "front" && phase !== "back")) return;
    const now = grab(video.current, region(), 2000);
    const sharpest = best.current && best.current.score > detail(now) ? best.current.picture : now;
    note("id-tapped", phase);
    await takeChosen(await toPhoto(sharpest, "id.jpg", 0.9), true);
  }

  async function chosenFile(file: File | undefined, scanned: boolean) {
    if (!file) return;
    setFileError(null);
    try {
      const photo = await fileToPhoto(file, 2200, 1_500_000);
      note("id-upload", phaseNow.current);
      await takeChosen(photo, scanned);
    } catch (err) {
      setFileError(err instanceof UnreadableFile ? err.message : "We couldn't open that file. Try another one.");
    }
  }

  // Looks in the background while the camera is open.
  useEffect(() => {
    if (!ready || (phase !== "front" && phase !== "back")) return;
    const back = phase === "back";
    let last: Uint8ClampedArray | null = null;
    let steadySince = 0;
    let lastLook = performance.now();
    let asking = false;
    let given = false;
    let over = false;
    let close = 0;
    let backLooks = 0;
    /** The reader found print on the last look, so there is an ID in view even if its edges can't be seen. */
    let print = false;

    const stop = loop(async () => {
      if (over || !video.current || !frame.current) return;
      const small = grab(video.current, region(), 320);
      const grey = greyOf(small);
      const moved = last ? movement(grey, last) : 20;
      last = grey;
      const now = performance.now();
      const dark = grey.reduce((s, v) => s + v, 0) / grey.length < 38;
      const sides = touch ? cardSides(grey, small.width, small.height, MARGIN / (1 + 2 * MARGIN)) : 0;
      setSeen(sides >= 3 || print);

      // A hand is never perfectly still; only real movement restarts the wait.
      const steady = moved <= 16;
      if (!steady) {
        steadySince = 0;
        best.current = null;
      } else steadySince ||= now;
      if (dark) return setHint(touch ? "It's dark. Turn on the light" : "It's dark. Find more light");
      // Someone who can't hold still is looked at anyway, every so often.
      const waited = now - lastLook > IMPATIENT_MS;
      if (!steady && !waited) return;

      const picture = grab(video.current, region(), touch ? LOOK_PX : 1800);
      const score = detail(picture);
      if (!best.current || score > best.current.score) best.current = { picture, score };
      const still = steady ? now - steadySince : 0;
      if (!waited && (still < STEADY_MS || (sides < 2 && !print && still < PATIENCE_MS))) return;
      if (asking) return;
      if (!back && looks.current >= MAX_LOOKS) {
        if (!given) note("stuck");
        given = true;
        return setHint("Tap the button to take the photo");
      }

      asking = true;
      lastLook = now;
      const file = await toPhoto(best.current.picture, back ? "back.jpg" : "id.jpg", 0.82);
      best.current = null;
      if (back) backLooks += 1;
      else looks.current += 1;
      // Not awaited: the camera stays smooth while the server reads.
      void cb.current.check(file).then((result) => {
        asking = false;
        lastLook = performance.now();
        if (over || !live.current || phaseNow.current !== phase) return;
        print = result.lines >= 3;
        if (back) {
          if (sameSide(front.current!.check, result)) return setHint("That's the front. Turn it over");
          // A back may hold little print, so after a few looks what's there will do.
          if (result.lines < 2 && backLooks < 5) return setHint("");
          over = true;
          return void acceptBack(file);
        }
        if (result.number && !result.expiredOn) close += 1;
        // Some IDs print no date we can find: the number twice is enough.
        if (result.good || close >= 2) {
          over = true;
          const h: Held = { file, url: URL.createObjectURL(file), scanned: true, check: result };
          setHeld(h);
          note("id-read");
          return acceptFront(h);
        }
        setHint(result.expiredOn ? "This ID looks out of date" : result.lines === 0 ? "" : result.lines < 4 ? "Move a little closer" : "Almost. Keep it flat and still");
      });
    }, 100);
    return () => {
      over = true;
      stop();
    };
  }, [ready, phase, region, touch, video, acceptBack, acceptFront, note]);

  const scanning = phase === "front" || phase === "back";
  const which = phase === "back" ? "back" : "front";
  const standing = touch ? `Place the ${which} of your ID in the box` : `Hold the ${which} of your ID up to the camera`;
  const words = !ready ? "Starting the camera…" : hint || (seen ? "ID found. Hold still" : standing);
  const told = phase === "noface" ? { title: "We couldn't see the photo on your ID", text: "Scan the front again, flat and without reflections on your photo." } : phase !== "feedback" || !held ? null : side === "back" ? { title: "That looks like the front", text: "Turn your ID over and show the other side." } : advice(held.check);

  return (
    <CameraStage title={side === "back" ? "Back of your ID" : "Front of your ID"} onClose={onClose}>
      <video ref={video} playsInline muted aria-label="Camera view"
        // A computer's camera faces you, so it is shown as a mirror. Photos are saved the right way round.
        className={cn("absolute inset-0 size-full object-cover", !touch && "-scale-x-100")} />
      <div
        ref={frame}
        // Placed with margins, not a transform: the capture reads its offsets.
        className={cn("absolute inset-x-0 bottom-40 top-0 m-auto aspect-[1.55] rounded-2xl transition-shadow", touch ? "w-[90%]" : "w-[58%]")}
      >
        <div className="pointer-events-none absolute inset-0 rounded-2xl shadow-[0_0_0_9999px_rgba(4,10,24,0.6)]" />
        {/* Three clear states: white while waiting, blue once an ID is in the box, green when it has been read. */}
        <div className={cn("pointer-events-none absolute inset-0 rounded-2xl border-2 transition-all duration-200",
          phase === "tick" ? "border-emerald-400 bg-emerald-400/25 shadow-[0_0_28px_6px_rgba(52,211,153,0.7)]" : seen && scanning ? "border-sky-400 shadow-[0_0_22px_4px_rgba(56,189,248,0.65)]" : "border-white/60")} />
        {(["left-0 top-0 rounded-tl-2xl border-l-[6px] border-t-[6px]", "right-0 top-0 rounded-tr-2xl border-r-[6px] border-t-[6px]", "bottom-0 left-0 rounded-bl-2xl border-b-[6px] border-l-[6px]", "bottom-0 right-0 rounded-br-2xl border-b-[6px] border-r-[6px]"] as const).map((corner) => (
          <span key={corner} aria-hidden className={cn("pointer-events-none absolute size-11 transition-colors duration-200", corner, phase === "tick" ? "border-emerald-400" : seen && scanning ? "border-sky-400" : "border-white")} />
        ))}
        {scanning && ready && seen ? <span className="scan-beam absolute inset-x-2 h-12 text-sky-400" aria-hidden /> : null}
        {phase === "tick" ? (
          <span className="absolute inset-0 m-auto flex size-20 items-center justify-center rounded-full bg-emerald-500 text-white duration-200 animate-in zoom-in-50"><Check className="size-11" strokeWidth={3} /></span>
        ) : null}
        {phase === "flip" ? (
          <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/70 text-white"><CreditCard className="card-flip size-24" strokeWidth={1.25} /></span>
        ) : null}
        {(phase === "checking" || phase === "feedback") && held ? (
          /* eslint-disable-next-line @next/next/no-img-element -- local preview */
          <img src={held.url} alt="The photo you took" className="absolute inset-0 size-full rounded-2xl bg-black object-contain" />
        ) : null}
        {phase === "checking" ? <span className="absolute inset-0 m-auto flex size-16 items-center justify-center rounded-full bg-black/70 text-white"><Loader2 className="size-9 animate-spin" /></span> : null}
      </div>

      {touch && scanning ? (
        torch === null ? (
          <button type="button" onClick={() => flashCamera.current?.click()} className="absolute right-3 top-3 flex min-h-12 items-center gap-2 rounded-full bg-amber-300 px-4 text-sm font-semibold text-black">
            <Flashlight className="size-5" /> Photo with flash
          </button>
        ) : (
          <button type="button" aria-pressed={torch} onClick={() => void switchTorch(!torch)}
            className={cn("absolute right-3 top-3 flex min-h-12 items-center gap-2 rounded-full px-4 text-sm font-semibold", torch ? "bg-amber-300 text-black" : "bg-black/60 text-white")}>
            {torch ? <Flashlight className="size-5" /> : <FlashlightOff className="size-5" />} {torch ? "Light on" : "Turn on light"}
          </button>
        )
      ) : null}

      <div className="absolute inset-x-0 bottom-0 flex min-h-40 flex-col items-center justify-end gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-white">
        {told ? (
          <div role="alert" className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-4 text-left text-black">
            <p className="font-semibold">{told.title}</p>
            <p className="text-sm">{told.text}</p>
            <div className="flex gap-2">
              <Button type="button" className="h-12 flex-1" onClick={() => { looks.current = 0; setHeld(null); if (phase === "noface") { front.current = null; setSide("front"); setPhase("front"); } else setPhase(side); }}>{phase === "noface" ? "Scan the front again" : "Try again"}</Button>
              <Button type="button" variant="outline" className="h-12 flex-1 border-black/20 bg-white text-black hover:bg-black/5 hover:text-black"
                onClick={() => { note("id-kept-anyway", phase); if (phase === "noface") void finish(backTaken.current?.file ?? null, true); else if (side === "back") void acceptBack(held!.file); else acceptFront(held!); }}>Use it anyway</Button>
            </div>
          </div>
        ) : (
          <>
            <p role="status" className={cn("rounded-full px-5 py-2.5 text-base font-semibold transition-colors", phase === "tick" ? "bg-emerald-500 text-white" : seen && scanning && !hint ? "bg-sky-500 text-white" : "bg-black/70")}>
              {phase === "checking" ? "Checking your photo…" : phase === "tick" ? "Captured" : phase === "flip" ? "Now turn it over" : words}
            </p>
            {fileError ? <p role="alert" className="rounded-lg bg-white px-3 py-2 text-sm text-destructive">{fileError}</p> : null}
            <div className={cn("grid w-full max-w-sm grid-cols-3 items-center", !scanning && "invisible")}>
              <button type="button" onClick={() => files.current?.click()} className="mx-auto flex min-h-12 flex-col items-center justify-center gap-0.5 px-2 text-xs">
                <ImageUp className="size-6" /> Upload
              </button>
              <button type="button" aria-label="Take the photo" disabled={!ready} onClick={() => void tap()} className="mx-auto size-[4.5rem] rounded-full border-4 border-white p-1 transition active:scale-95 disabled:opacity-40">
                <span className="block size-full rounded-full bg-white" />
              </button>
              {nextCamera ? (
                <button type="button" onClick={nextCamera} className="mx-auto flex min-h-12 flex-col items-center justify-center gap-0.5 px-2 text-xs">
                  <SwitchCamera className="size-6" /> Switch
                </button>
              ) : <span />}
            </div>
            <button type="button" onClick={() => void finish(null)} className={cn("min-h-10 text-sm underline", phase !== "back" && "hidden")}>There&apos;s nothing on the back</button>
          </>
        )}
      </div>
      <input ref={files} type="file" accept={PHOTO_OR_PDF} className="sr-only" tabIndex={-1} aria-label="Upload a file"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void chosenFile(f, false); }} />
      <input ref={flashCamera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Photo with flash"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void chosenFile(f, false); }} />
    </CameraStage>
  );
}
