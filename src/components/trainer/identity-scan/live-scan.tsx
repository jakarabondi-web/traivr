"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CheckCircle2, Loader2, ScanFace, ScanLine, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { Turn } from "@/lib/identity/review/liveness";
import { checkIdFace, checkIdPhoto, noteScan, prepareScanner, type IdCheck } from "@/server/actions/identity-scan";
import { submitManualVerificationAction } from "@/server/actions/manual-verification";
import type { CameraProblem } from "./camera";
import { CameraHelp } from "./camera-help";
import { CameraStage } from "./camera-stage";
import { FaceScanner, type FaceScan } from "./face-scanner";
import { faceTracker } from "./face-tracker";
import { IdScanner, type IdPhotos } from "./id-scanner";
import { IdUpload } from "./id-upload";
import { PhoneHandoff } from "./phone-handoff";
import { PhotoCheck } from "./photo-check";
import { PhotoPicker } from "./photo-picker";

type Step = "intro" | "id" | "face" | "selfie" | "sending" | "retake" | "done";
const UNREAD: IdCheck = { good: false, number: false, expiry: false, expiredOn: null, lines: 0, passport: false, marks: [], note: null };
const READ_LIMIT_MS = 15_000;

/**
 * ID, then face, then done. What the ID says is read out of sight; people are
 * only told about a photo when there is something to fix. `handoff` is set on
 * a phone that arrived from a computer's code, and stands in for signing in.
 */
export function LiveScan({ turns, code, handoff = null }: { turns: Turn[]; code: string; handoff?: string | null }) {
  const [step, setStep] = useState<Step>("intro");
  const [consented, setConsented] = useState(false);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [selfie, setSelfie] = useState<{ file: File; url: string } | null>(null);
  const [advice, setAdvice] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const id = useRef<IdPhotos | null>(null);
  const face = useRef<FaceScan | null>(null);

  useEffect(() => () => { if (selfie) URL.revokeObjectURL(selfie.url); }, [selfie]);

  const note = useCallback((n: Parameters<typeof noteScan>[0]) => void noteScan(n, handoff).catch(() => {}), [handoff]);
  const trouble = useCallback((p: CameraProblem) => {
    setProblem(p);
    note({ what: "camera-problem", detail: p });
  }, [note]);

  const check = useCallback(async (photo: File) => {
    const data = new FormData();
    data.set("document", photo);
    if (handoff) data.set("handoff", handoff);
    return Promise.race([checkIdPhoto(data).catch(() => UNREAD), new Promise<IdCheck>((done) => setTimeout(() => done(UNREAD), READ_LIMIT_MS))]);
  }, [handoff]);

  const checkFace = useCallback(async (photo: File, sealed: string | null) => {
    const data = new FormData();
    data.set("document", photo);
    if (sealed) data.set("note", sealed);
    if (handoff) data.set("handoff", handoff);
    return checkIdFace(data);
  }, [handoff]);

  function start() {
    void prepareScanner(handoff).catch(() => {});
    // Fetched now, so the face scan starts at once later.
    void faceTracker().catch(() => {});
    note({ what: "opened" });
    setStep("id");
  }

  function gotId(photos: IdPhotos) {
    id.current = photos;
    if (face.current) return void send(false);
    setStep("face");
  }
  function gotFace(scan: FaceScan) {
    face.current = scan;
    note({ what: "face-done" });
    void send(false);
  }

  async function send(anyway: boolean) {
    const ids = id.current;
    const f = face.current;
    if (!ids || !f) return;
    setStep("sending");
    setError(null);
    const data = new FormData();
    data.set("document", ids.front);
    data.set("documentScanned", String(ids.scanned));
    if (ids.check.note) data.set("note", ids.check.note);
    if (ids.back) data.set("documentBack", ids.back);
    data.set("selfie", f.front);
    for (const t of f.turns) data.append("turn", t);
    if (handoff) data.set("handoff", handoff);
    data.set("consent", "true");
    // The camera step already looked for the portrait, and said so if it was missing.
    data.set("idFaceTried", "true");
    if (anyway) data.set("sendAnyway", "true");
    try {
      const result = await submitManualVerificationAction({ status: "idle" }, data);
      if (result.status === "success") return setStep("done");
      setAdvice(result.advice ?? []);
      setError(result.status === "retake" ? null : (result.message ?? "That didn't work. Please try again."));
    } catch {
      setAdvice([]);
      setError("Your connection dropped. Nothing was lost, so you can send it again.");
    }
    setStep("retake");
  }

  const close = () => {
    note({ what: "left", detail: step });
    setStep("intro");
  };
  const stuck = problem ? (
    <div className="space-y-4">
      <PhoneHandoff showCode />
      <CameraHelp problem={problem} onRetry={() => setProblem(null)} />
    </div>
  ) : null;

  if (step === "intro") {
    return (
      <div className="space-y-5">
        {handoff ? null : <PhoneHandoff showCode />}
        <ul className="space-y-3 text-sm">
          <li className="flex gap-3"><ScanLine className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>Show your ID.</strong> A national ID, passport, driver&apos;s licence or residence permit.</span></li>
          <li className="flex gap-3"><ScanFace className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>Show your face.</strong> Look at the camera, then turn your head when asked.</span></li>
          <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>A person decides.</strong> Your photos are encrypted, and deleted after the decision.</span></li>
        </ul>
        <Label className="flex items-start gap-2.5 text-sm font-normal">
          <Checkbox checked={consented} onCheckedChange={(v) => setConsented(v === true)} className="mt-0.5" />
          <span>
            I agree to my ID and face being scanned and compared by software to verify my identity. Face data isn&apos;t kept.
            The result stays, with a scrambled code of my ID number so one ID can&apos;t be used on two accounts.{" "}
            <Link href="/legal/privacy#identity" target="_blank" className="font-medium underline">How we handle ID and face checks</Link>
          </span>
        </Label>
        <Button type="button" variant="violet" className="h-12 w-full" disabled={!consented} onClick={start}>
          <Camera className="size-4" /> Start
        </Button>
      </div>
    );
  }

  if (step === "id") {
    return stuck ? (
      <div className="space-y-4">{stuck}<IdUpload check={check} checkFace={checkFace} onDone={gotId} /></div>
    ) : (
      <IdScanner check={check} checkFace={checkFace} onDone={gotId} onProblem={trouble} onClose={close} onNote={note} />
    );
  }

  if (step === "face" && !problem) {
    return (
      <CameraStage title="Your face" tall onClose={close}>
        <FaceScanner turns={turns} onDone={gotFace} onProblem={trouble} onPhotoInstead={() => setStep("selfie")} />
      </CameraStage>
    );
  }

  if (step === "selfie" || step === "face") {
    return selfie ? (
      <PhotoCheck url={selfie.url} label="Your selfie" onRetake={() => setSelfie(null)} onKeep={() => gotFace({ front: selfie.file, turns: [] })} />
    ) : (
      <div className="space-y-4">
        {step === "face" ? <CameraHelp problem={problem!} onRetry={() => setProblem(null)} /> : null}
        <div className="space-y-1 text-sm">
          <p className="font-medium">Selfie holding your code</p>
          <p className="text-muted-foreground">Write <strong className="font-mono text-base text-foreground">{code}</strong> on paper and hold it below your chin. It shows the photo is new.</p>
        </div>
        <PhotoPicker facing="user" maxBytes={900_000} onPhoto={(f) => setSelfie({ file: f, url: URL.createObjectURL(f) })} />
        {step === "selfie" ? <button type="button" onClick={() => setStep("face")} className="block min-h-10 w-full text-center text-sm text-muted-foreground underline">Scan my face instead</button> : null}
      </div>
    );
  }

  if (step === "sending") {
    return (
      <div role="status" className="flex flex-col items-center gap-3 rounded-2xl border border-border p-10 text-center">
        <Loader2 className="size-9 animate-spin text-primary" />
        <p className="font-medium">Sending securely</p>
        <p className="text-sm text-muted-foreground">This takes a few seconds. Keep this page open.</p>
      </div>
    );
  }

  if (step === "retake") {
    return (
      <div role="alert" className="space-y-4 rounded-xl border border-warning/50 bg-warning/10 p-5 text-sm">
        <p className="text-base font-medium">{error ? "Not sent yet" : "One more try"}</p>
        {error ? <p>{error}</p> : <ul className="space-y-1">{advice.map((l) => <li key={l}>• {l}</li>)}</ul>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => { setSelfie(null); face.current = null; setStep("face"); }}>Redo my face</Button>
          <Button type="button" variant="outline" onClick={() => setStep("id")}>Redo my ID</Button>
        </div>
        <button type="button" className="min-h-10 underline" onClick={() => void send(!error)}>
          {error ? "Send again" : "Send it anyway. A person will check it."}
        </button>
      </div>
    );
  }

  return (
    <div role="status" className="flex flex-col items-center gap-3 rounded-2xl border border-success/40 bg-success/5 p-10 text-center">
      <CheckCircle2 className="size-12 text-success" />
      <p className="text-lg font-semibold">All done</p>
      <p className="text-sm text-muted-foreground">
        Our team will confirm it and email you.{handoff ? " You can close this page. Your computer will update by itself." : ""}
      </p>
    </div>
  );
}
