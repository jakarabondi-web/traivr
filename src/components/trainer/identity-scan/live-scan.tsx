"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CreditCard, Loader2, ScanFace, ScanLine, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { Turn } from "@/lib/identity/review/liveness";
import { cn } from "@/lib/utils/cn";
import { fileToPhoto } from "@/lib/utils/to-photo";
import { prepareScanner, scanIdentityDocument, type ScannedDetails } from "@/server/actions/identity-scan";
import { IDENTITY_DOCUMENTS, type IdentityDocument } from "@/lib/identity/review/documents";
import { submitManualVerificationAction } from "@/server/actions/manual-verification";
import type { CameraProblem } from "./camera";
import { CameraHelp } from "./camera-help";
import { appendDetails, DetailsFields, detailsComplete, NO_DETAILS, type IdDetails } from "./details-fields";
import { DocumentReading } from "./document-reading";
import { DocumentScanner } from "./document-scanner";
import { FaceScanner, type FaceScan } from "./face-scanner";
import { faceTracker } from "./face-tracker";
import { PhoneHandoff } from "./phone-handoff";
import { PhotoCheck, usePhotoWarning } from "./photo-check";
import { PhotoPicker } from "./photo-picker";

type Step = "intro" | "document" | "details" | "back" | "face" | "sending" | "retake" | "done";
const STEPS: Array<[Step[], string]> = [
  [["document", "details", "back"], "Your ID"],
  [["face"], "Your face"],
  [["sending", "retake", "done"], "Finish"],
];
const UNREAD: ScannedDetails = { country: null, number: null, expires: null, rotation: 0, boxes: [], nameFound: false, noExpiry: false, numberChoices: [] };
/** Past this, they fill the form in themselves instead of watching a spinner. */
const READ_LIMIT_MS = 20_000;

type Shot = { file: File; url: string; scanned: boolean };

/** The guided scan: ID, its back if it has one, then face. Every step can also take a photo or a file. */
export function LiveScan({ turns, code, countries }: { turns: Turn[]; code: string; countries: Array<{ code: string; name: string }> }) {
  const [step, setStep] = useState<Step>("intro");
  const [kind, setKind] = useState<IdentityDocument>("NATIONAL_ID");
  const passport = kind === "PASSPORT";
  const [consented, setConsented] = useState(false);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [photo, setPhoto] = useState<Shot | null>(null);
  const [back, setBack] = useState<Shot | null>(null);
  const [selfie, setSelfie] = useState<Shot | null>(null);
  const [selfiePhoto, setSelfiePhoto] = useState(false);
  const warning = usePhotoWarning(step === "details" ? (photo?.url ?? null) : null);
  const [reading, setReading] = useState<ScannedDetails | null>(null);
  const [details, setDetails] = useState<IdDetails>(NO_DETAILS);
  const [advice, setAdvice] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const scan = useRef<FaceScan | null>(null);
  const top = useRef<HTMLDivElement>(null);

  // Bring the camera into view on a phone, where the page header pushes it down.
  useEffect(() => {
    if (step !== "intro") top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [step]);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  useEffect(() => () => { if (back) URL.revokeObjectURL(back.url); }, [back]);
  useEffect(() => () => { if (selfie) URL.revokeObjectURL(selfie.url); }, [selfie]);

  const shot = (file: File, scanned: boolean): Shot => ({ file, url: URL.createObjectURL(file), scanned });

  const latest = useRef(0);
  const readPhoto = useCallback(async (file: File, scanned: boolean) => {
    const turn = ++latest.current;
    setPhoto({ file, url: URL.createObjectURL(file), scanned });
    setReading(null);
    setStep("details");
    // Fetched while the ID is being read, so the face scan starts at once.
    void faceTracker().catch(() => {});
    const data = new FormData();
    data.set("document", file);
    const found = await Promise.race([
      scanIdentityDocument(data).catch(() => UNREAD),
      new Promise<ScannedDetails>((done) => setTimeout(() => done(UNREAD), READ_LIMIT_MS)),
    ]);
    // A newer photo was chosen while this one was being read.
    if (turn !== latest.current) return;
    setDetails({ country: found.country ?? "", number: found.number ?? "", expires: found.expires ?? "", noExpiry: found.noExpiry });
    setReading(found);
  }, []);

  async function send(anyway: boolean) {
    if (!photo || !scan.current) return;
    setStep("sending");
    setError(null);
    const data = new FormData();
    data.set("document", photo.file);
    data.set("documentType", kind);
    data.set("documentScanned", String(photo.scanned));
    if (back && !passport) data.set("documentBack", back.file);
    data.set("selfie", scan.current.front);
    for (const t of scan.current.turns) data.append("turn", t);
    appendDetails(data, details);
    data.set("consent", "true");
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

  /** After the ID: its back, then the face, skipping anything already done. */
  function afterId(hasBack: boolean) {
    if (!passport && !hasBack) return setStep("back");
    if (scan.current) return void send(false);
    setStep("face");
  }

  const help = problem ? <CameraHelp problem={problem} onRetry={() => setProblem(null)} /> : null;
  const or = <p className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">or use a photo</p>;

  return (
    <div ref={top} className="scroll-mt-4 space-y-4">
      {step !== "intro" ? (
        <ol className="grid grid-cols-3 gap-2 text-xs">
          {STEPS.map(([, label], i) => {
            const now = STEPS.findIndex(([s]) => s.includes(step));
            const done = i < now || step === "done";
            return (
              <li key={label} className="space-y-1.5">
                <span className={cn("block h-1 rounded-full", done ? "bg-success" : i === now ? "bg-primary" : "bg-border")} />
                <span className={i === now ? "font-medium" : "text-muted-foreground"}>{label}</span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {step === "intro" ? (
        <div className="space-y-5">
          <ul className="space-y-3 text-sm">
            <li className="flex gap-3"><ScanLine className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>Show your ID.</strong> Scan it, take a photo or upload a file. We read the details for you.</span></li>
            <li className="flex gap-3"><ScanFace className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>Scan your face.</strong> Look at the camera, then turn your head when asked.</span></li>
            <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>A person decides.</strong> Your photos and ID details are stored encrypted, and deleted after the decision.</span></li>
          </ul>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Which ID will you use?</legend>
            <div className="grid grid-cols-2 gap-2">
              {IDENTITY_DOCUMENTS.map(([value, label]) => (
                <button key={label} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}
                  className={cn("flex min-h-14 items-center gap-2 rounded-lg border p-3 text-left text-sm font-medium", kind === value ? "border-primary bg-primary/5" : "border-border")}>
                  <CreditCard className="size-5 shrink-0" /> {label}
                </button>
              ))}
            </div>
          </fieldset>

          <Label className="flex items-start gap-2.5 text-sm font-normal">
            <Checkbox checked={consented} onCheckedChange={(v) => setConsented(v === true)} className="mt-0.5" />
            <span>
              I agree to my ID and face being scanned and compared by software to verify my identity. Face data isn&apos;t kept.
              The result stays, with a scrambled code of my ID number so one ID can&apos;t be used on two accounts.{" "}
              <Link href="/legal/privacy#identity" target="_blank" className="font-medium underline">How we handle ID and face checks</Link>
            </span>
          </Label>

          <Button type="button" variant="violet" className="h-12 w-full" disabled={!consented} onClick={() => { void prepareScanner().catch(() => {}); setStep("document"); }}>
            <ScanLine className="size-4" /> Start
          </Button>
          <PhoneHandoff />
        </div>
      ) : null}

      {step === "document" ? (
        <>
          <p className="text-sm text-muted-foreground">
            Lay the side with your photo on a plain, contrasting surface. It captures by itself, or tap the white button.
          </p>
          {help ?? <DocumentScanner passport={passport} onPhoto={(f) => void readPhoto(f, true)} onProblem={setProblem} />}
          <PhoneHandoff key={problem ? "stuck" : "fine"} showCode={problem !== null} />
          {or}
          <PhotoPicker facing="environment" onPhoto={(f) => void readPhoto(f, false)} />
        </>
      ) : null}

      {step === "details" && photo ? (
        <div className="space-y-4">
          <DocumentReading photoUrl={photo.url} result={reading} />
          {reading ? (
            <>
              <div>
                <p className="font-medium">{detailsComplete(details) ? "Check these match your ID" : "Fill in what we couldn't read"}</p>
                {!reading.nameFound ? <p className="text-sm text-warning-foreground">We couldn&apos;t find your account name on this ID. Check the photo is clear and it&apos;s your own ID.</p> : null}
              </div>
              {warning ? <p role="status" className="rounded-lg bg-warning/10 p-3 text-sm">{warning} Taking it again will avoid a delay.</p> : null}
              <DetailsFields value={details} onChange={setDetails} countries={countries} numberChoices={reading.numberChoices} />
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="h-12" onClick={() => setStep("document")}>Retake</Button>
                <Button type="button" variant="violet" className="h-12 flex-1" disabled={!detailsComplete(details)} onClick={() => afterId(back !== null)}>These are right</Button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {step === "back" ? (
        back ? (
          <PhotoCheck url={back.url} label="Back of your ID" onKeep={() => afterId(true)} onRetake={() => setBack(null)} />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Now turn it over and show the <strong className="text-foreground">back</strong>.</p>
            {problem ? <PhoneHandoff showCode note="You'll start again with your ID there." /> : null}
            {help ?? <DocumentScanner passport={false} back onPhoto={async (f) => setBack(shot(await fileToPhoto(f, 1600, 700_000), true))} onProblem={setProblem} />}
            {or}
            <PhotoPicker facing="environment" maxBytes={700_000} onPhoto={(f) => setBack(shot(f, false))} />
            <button type="button" onClick={() => afterId(true)} className="block min-h-10 w-full text-center text-sm text-muted-foreground underline">My ID has no back side</button>
          </>
        )
      ) : null}

      {step === "face" ? (
        selfiePhoto ? (
          selfie ? (
            <PhotoCheck url={selfie.url} label="Your selfie" onRetake={() => setSelfie(null)} onKeep={() => { scan.current = { front: selfie.file, turns: [] }; void send(false); }} />
          ) : (
            <>
              <div className="space-y-1 text-sm">
                <p className="font-medium">Selfie holding your code</p>
                <p className="text-muted-foreground">Write <strong className="font-mono text-base text-foreground">{code}</strong> on paper and hold it below your chin. It shows the photo is new.</p>
              </div>
              <PhotoPicker facing="user" maxBytes={900_000} onPhoto={(f) => setSelfie(shot(f, false))} />
              <button type="button" onClick={() => { setProblem(null); setSelfiePhoto(false); }} className="block min-h-10 w-full text-center text-sm text-muted-foreground underline">Scan my face instead</button>
            </>
          )
        ) : (
          <>
            {help ?? <FaceScanner turns={turns} onDone={(s) => { scan.current = s; void send(false); }} onProblem={setProblem} />}
            {problem ? <PhoneHandoff showCode note="You'll start again with your ID there." /> : null}
            <button type="button" onClick={() => setSelfiePhoto(true)} className="block min-h-10 w-full text-center text-sm text-muted-foreground underline">Use a selfie photo instead. Review takes longer.</button>
          </>
        )
      ) : null}

      {step === "sending" ? (
        <div role="status" className="flex flex-col items-center gap-3 rounded-2xl border border-border p-10 text-center">
          <Loader2 className="size-9 animate-spin text-primary" />
          <p className="font-medium">Checking your scan</p>
          <p className="text-sm text-muted-foreground">Comparing your face with your ID. This takes a few seconds.</p>
        </div>
      ) : null}

      {step === "retake" ? (
        <div role="alert" className="space-y-4 rounded-xl border border-warning/50 bg-warning/10 p-5 text-sm">
          <p className="text-base font-medium">{error ? "Not sent yet" : "One more try"}</p>
          {error ? <p>{error}</p> : <ul className="space-y-1">{advice.map((l) => <li key={l}>• {l}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => { setSelfie(null); setStep("face"); }}>Redo my face</Button>
            <Button type="button" variant="outline" onClick={() => { setBack(null); setStep("document"); }}>Redo my ID</Button>
          </div>
          <button type="button" className="min-h-10 underline" onClick={() => void send(!error)}>
            {error ? "Send again" : "Send it anyway. A person will check it."}
          </button>
        </div>
      ) : null}

      {step === "done" ? (
        <div role="status" className="flex flex-col items-center gap-3 rounded-2xl border border-success/40 bg-success/5 p-10 text-center">
          <CheckCircle2 className="size-12 text-success" />
          <p className="text-lg font-semibold">Scan complete</p>
          <p className="text-sm text-muted-foreground">Our team will confirm it and email you.</p>
        </div>
      ) : null}
    </div>
  );
}
