"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Sun, SwitchCamera } from "lucide-react";

import { faceHint, headYaw, TURNED_YAW, type FaceHint } from "@/lib/identity/review/camera-guides";
import { photoQuality } from "@/lib/identity/review/face-score";
import type { Turn } from "@/lib/identity/review/liveness";
import { cn } from "@/lib/utils/cn";
import { buzz, grab, greyOf, loop, toPhoto, toVideo, useCamera, type CameraProblem } from "./camera";
import { faceTracker } from "./face-tracker";

const HINTS: Record<Exclude<FaceHint, "ok">, string> = {
  none: "Put your face in the oval",
  many: "Only you should be in view",
  closer: "Move closer",
  back: "Move back a little",
  centre: "Centre your face in the oval",
  straight: "Look straight at the camera",
  dark: "Hold the phone closer, or find more light",
};
const HOLD_MS = 800;

export type FaceScan = { front: File; turns: File[] };

/** Follows the face (nothing is drawn on it), takes a straight photo, then asks for head turns in the order the server chose. */
export function FaceScanner({ turns, onDone, onProblem, onPhotoInstead }: { turns: Turn[]; onPhotoInstead: () => void; onDone: (scan: FaceScan) => void; onProblem: (p: CameraProblem) => void }) {
  const { video, ready, problem, nextCamera } = useCamera("user");
  const [hint, setHint] = useState("Starting the camera…");
  const [step, setStep] = useState(0);
  const [hold, setHold] = useState(0);
  // Front cameras have no flashlight, so the screen itself lights the face.
  const [glow, setGlow] = useState(false);
  const glowChosen = useRef(false);
  const finish = useRef(onDone);

  useEffect(() => {
    finish.current = onDone;
  }, [onDone]);
  useEffect(() => {
    if (problem) onProblem(problem);
  }, [problem, onProblem]);

  useEffect(() => {
    if (!ready) return;
    let at = 0;
    let since = 0;
    let lostAt = 0;
    let wrongAt = 0;
    let ahead = 0;
    let darkSince = 0;
    let front: File | null = null;
    let frames: File[] = [];
    let over = false;
    const restart = () => {
      at = 0;
      since = 0;
      front = null;
      frames = [];
      setStep(0);
      setHold(0);
    };

    const stop = loop(async () => {
      const v = video.current;
      if (over || !v) return;
      const track = await faceTracker();
      const view = toVideo(v, { x: 0, y: 0, w: v.clientWidth, h: v.clientHeight });
      const picture = grab(v, view, 480);
      const faces = await track(picture);
      if (over) return;

      const main = faces.reduce<(typeof faces)[number] | null>((a, b) => (!a || b.box.w > a.box.w ? b : a), null);

      const grey = greyOf(grab(v, view, 160));
      const yaw = main ? headYaw(main.points[0]!, main.points[16]!, main.points[30]!) : 0;
      const look = {
        // A small second face is usually a poster or a screen behind them.
        faces: main ? faces.filter((f) => f.box.w > main.box.w * 0.5).length : 0,
        centre: main ? { x: (main.box.x + main.box.w / 2) / picture.width, y: (main.box.y + main.box.h / 2) / picture.height } : { x: 0, y: 0 },
        width: main ? main.box.w / picture.width : 0,
        yaw,
        brightness: grey.reduce((s, x) => s + x, 0) / grey.length,
      };
      const now = performance.now();

      // Comes on by itself in the dark, unless they have already chosen.
      if (look.brightness < 60 && !glowChosen.current) {
        darkSince ||= now;
        if (now - darkSince > 700) {
          glowChosen.current = true;
          setGlow(true);
        }
      } else darkSince = 0;

      // Losing the face midway could mean someone else stepped in: start again.
      if (at > 0 && look.faces !== 1) {
        lostAt ||= now;
        if (now - lostAt > 1200) restart();
        return setHint(HINTS[look.faces > 1 ? "many" : "none"]);
      }
      lostAt = 0;

      if (at === 0) {
        const advice = faceHint(look);
        if (advice !== "ok") {
          // One stray reading doesn't undo a good hold.
          wrongAt ||= now;
          if (since && now - wrongAt < 350) return;
          since = 0;
          setHold(0);
          return setHint(HINTS[advice]);
        }
        wrongAt = 0;
        since ||= now;
        setHint("Perfect. Hold still");
        setHold(Math.min(1, (now - since) / HOLD_MS));
        if (now - since < HOLD_MS) return;
        const shot = grab(v, view, 1400);
        const small = grab(v, view, 480);
        if (photoQuality(greyOf(small), small.width, small.height).blurry) {
          since = 0;
          return setHint("Hold still a moment longer");
        }
        ahead = yaw;
        front = await toPhoto(shot, "selfie.jpg", 0.9);
      } else {
        const wanted = turns[at - 1]!;
        const turned = wanted === "left" ? yaw - ahead : ahead - yaw;
        setHold(Math.max(0, Math.min(1, turned / TURNED_YAW)));
        setHint(wanted === "left" ? "Slowly turn your head to your left" : "Slowly turn your head to your right");
        if (turned < TURNED_YAW) return;
        frames.push(await toPhoto(grab(v, view, 900), `turn-${at}.jpg`, 0.85));
      }

      buzz();
      at += 1;
      since = 0;
      setStep(at);
      setHold(0);
      if (at > turns.length && front) {
        over = true;
        setHint("Face scan complete");
        const scan = { front, turns: frames };
        setTimeout(() => finish.current(scan), 900);
      }
    }, 60);
    return () => {
      over = true;
      stop();
    };
  }, [ready, turns, video]);

  const total = turns.length + 1;
  const turning = step > 0 && step < total ? turns[step - 1] : null;
  const complete = step >= total;
  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      {/* Mirrored, the way people expect to see themselves. Photos are saved unmirrored. */}
      <video ref={video} playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" aria-label="Camera view" />
      <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid meet" className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
        <defs>
          <mask id="face-oval" maskUnits="userSpaceOnUse" x="-600" y="-800" width="1500" height="2000">
            <rect x="-600" y="-800" width="1500" height="2000" fill="white" />
            <ellipse cx="150" cy="178" rx="98" ry="130" fill="black" />
          </mask>
        </defs>
        <rect x="-600" y="-800" width="1500" height="2000" fill={glow ? "#ffffff" : "rgba(4,10,24,0.62)"} mask="url(#face-oval)" />
        <ellipse cx="150" cy="178" rx="103" ry="135" fill="none" stroke={glow ? "rgba(4,10,24,0.15)" : "rgba(255,255,255,0.3)"} strokeWidth="5" />
        {/* Starts at the top of the oval and fills clockwise. */}
        <path
          d="M150 43 A103 135 0 1 1 149.9 43" fill="none" strokeWidth="7" strokeLinecap="round" pathLength={1}
          stroke={complete ? "#34d399" : "#38bdf8"}
          strokeDasharray={`${Math.min(1, (step + hold) / total)} 2`}
          opacity={step + hold > 0 ? 1 : 0}
          className="transition-[stroke-dasharray] duration-150"
        />
      </svg>
      <button
        type="button"
        aria-pressed={glow}
        onClick={() => {
          glowChosen.current = true;
          setGlow((g) => !g);
        }}
        className={cn("absolute right-3 top-3 flex min-h-12 items-center gap-2 rounded-full px-4 text-sm font-semibold", glow ? "bg-amber-300 text-black" : "bg-black/70 text-white")}
      >
        <Sun className="size-5" /> {glow ? "Light on" : "Screen light"}
      </button>
      {nextCamera ? (
        <button type="button" aria-label="Switch camera" onClick={nextCamera} className="absolute left-3 top-3 flex size-12 items-center justify-center rounded-full bg-black/70 text-white">
          <SwitchCamera className="size-5" />
        </button>
      ) : null}
      {complete ? (
        <span className="absolute inset-x-0 top-[38%] mx-auto flex size-20 items-center justify-center rounded-full bg-emerald-500 text-white duration-200 animate-in zoom-in-50" aria-hidden><Check className="size-11" strokeWidth={3} /></span>
      ) : null}
      {turning ? (
        // The picture is mirrored, so their left is also the left of the screen.
        <span className={cn("absolute top-[42%] flex size-14 animate-pulse items-center justify-center rounded-full bg-sky-500 text-white", turning === "left" ? "left-3" : "right-3")} aria-hidden>
          {turning === "left" ? <ArrowLeft className="size-8" /> : <ArrowRight className="size-8" />}
        </span>
      ) : null}
      <div className="absolute inset-x-0 bottom-0 space-y-2.5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-center">
        <p role="status" className="mx-auto w-fit rounded-full bg-black/70 px-4 py-2 text-base font-semibold text-white">{hint}</p>
        <div className="flex justify-center gap-1.5" aria-label={`Step ${Math.min(step + 1, total)} of ${total}`}>
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={cn("h-1.5 w-8 rounded-full", i < step ? "bg-emerald-400" : i === step ? "bg-sky-400" : glow ? "bg-black/15" : "bg-white/30")} />
          ))}
        </div>
        <button type="button" onClick={onPhotoInstead} className={cn("min-h-10 text-sm underline", glow ? "text-black" : "text-white")}>Trouble scanning? Use a selfie</button>
      </div>
    </div>
  );
}
