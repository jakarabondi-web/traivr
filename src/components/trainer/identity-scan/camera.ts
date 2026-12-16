"use client";

import { useEffect, useRef, useState } from "react";

export type CameraProblem = "denied" | "missing" | "busy";

/** Sharp enough for an ID's small print, without the largest sizes that make some phones stutter. */
const FINE_PRINT = { width: { ideal: 2560 }, height: { ideal: 1440 }, focusMode: { ideal: "continuous" } } as MediaTrackConstraints;

/** Opens a camera for as long as the component is on screen, and always turns it off after. */
export function useCamera(facing: "environment" | "user") {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  /** The phone's flashlight: on, off, or null once we know this browser won't switch it. */
  const [torch, setTorch] = useState<boolean | null>(false);
  const track = useRef<MediaStreamTrack | null>(null);
  /** Cameras that make sense here; more than one means there's something to switch to. */
  const [cameras, setCameras] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let live = true;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { ...(chosen ? { deviceId: { exact: chosen } } : { facingMode: { ideal: facing } }), ...(facing === "environment" ? FINE_PRINT : { width: { ideal: 1920 }, height: { ideal: 1080 } }) },
        });
        if (!live || !video.current) return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        track.current = stream.getVideoTracks()[0] ?? null;
        // Some browsers leave this waiting for ever when another app has the camera.
        await Promise.race([video.current.play(), new Promise((_, no) => setTimeout(() => no(new DOMException("", "TimeoutError")), 10_000))]);
        if (live) setReady(true);
        // Names are only given once the camera is allowed.
        const all = (await navigator.mediaDevices.enumerateDevices?.().catch(() => []))?.filter((d) => d.kind === "videoinput" && d.deviceId) ?? [];
        const wrongWay = facing === "environment" ? /front|user/i : /back|rear|environment/i;
        const usable = all.filter((d) => !wrongWay.test(d.label));
        if (live) setCameras(usable.map((d) => d.deviceId));
      } catch (err) {
        if (!live) return;
        const name = err instanceof DOMException ? err.name : "";
        setProblem(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "busy");
      }
    })();
    return () => {
      live = false;
      // Stopping the camera also turns the flashlight off.
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing, chosen]);

  async function switchTorch(on: boolean) {
    // Tried for real instead of trusting what the browser reports: some
    // phones have a light they don't admit to, and others the reverse.
    try {
      await track.current!.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      const told = track.current!.getCapabilities?.() as { torch?: boolean } | undefined;
      const now = track.current!.getSettings?.() as { torch?: boolean } | undefined;
      setTorch(now?.torch === on || told?.torch ? on : null);
    } catch {
      setTorch(null);
    }
  }

  function nextCamera() {
    const now = track.current?.getSettings?.().deviceId ?? chosen;
    const next = cameras[(cameras.findIndex((id) => id === now) + 1) % cameras.length];
    if (!next) return;
    setReady(false);
    setTorch(false);
    setChosen(next);
  }

  return { video, ready, problem, torch, switchTorch, nextCamera: cameras.length > 1 ? nextCamera : null };
}

export type Rect = { x: number; y: number; w: number; h: number };

/** Turns a box on screen into the matching part of the camera picture (the video fills its holder, cropped). */
export function toVideo(video: HTMLVideoElement, box: Rect): Rect {
  const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight);
  const left = (video.videoWidth * scale - video.clientWidth) / 2;
  const top = (video.videoHeight * scale - video.clientHeight) / 2;
  const x = Math.max(0, (box.x + left) / scale);
  const y = Math.max(0, (box.y + top) / scale);
  return { x, y, w: Math.min(video.videoWidth - x, box.w / scale), h: Math.min(video.videoHeight - y, box.h / scale) };
}

export function grab(video: HTMLVideoElement, from: Rect, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(from.w, from.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(from.w * scale));
  canvas.height = Math.max(1, Math.round(from.h * scale));
  canvas.getContext("2d", { willReadFrequently: maxEdge <= 400 })!.drawImage(video, from.x, from.y, from.w, from.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function greyOf(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Uint8ClampedArray(data.length / 4);
  for (let i = 0; i < grey.length; i++) grey[i] = data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114;
  return grey;
}

export function toPhoto(canvas: HTMLCanvasElement, name: string, quality = 0.9): Promise<File> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(new File([b], name, { type: "image/jpeg" })) : reject(new Error("no photo"))), "image/jpeg", quality)
  );
}

/** A short buzz on phones that allow it, so a capture is felt as well as seen. */
export function buzz() {
  navigator.vibrate?.(60);
}

/** Runs `step` repeatedly, never overlapping, at most every `gap` ms, until stopped. */
export function loop(step: () => Promise<void> | void, gap: number): () => void {
  let live = true;
  void (async () => {
    while (live) {
      const began = performance.now();
      try {
        await step();
      } catch (err) {
        console.error("[identity-scan]", err);
      }
      await new Promise((r) => setTimeout(r, Math.max(16, gap - (performance.now() - began))));
    }
  })();
  return () => {
    live = false;
  };
}

/** How much fine detail a picture holds. Only good for comparing frames of the same scene. */
export function detail(canvas: HTMLCanvasElement): number {
  const small = document.createElement("canvas");
  const k = Math.min(1, 900 / canvas.width);
  small.width = Math.round(canvas.width * k);
  small.height = Math.round(canvas.height * k);
  small.getContext("2d", { willReadFrequently: true })!.drawImage(canvas, 0, 0, small.width, small.height);
  const g = greyOf(small);
  let sum = 0;
  for (let i = 0; i + small.width + 1 < g.length; i += 2) sum += (g[i]! - g[i + 1]!) ** 2 + (g[i]! - g[i + small.width]!) ** 2;
  return sum;
}

/** A phone or tablet. Asked directly because some phones answer the CSS pointer question wrongly. */
export const isTouchDevice = () => typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
