"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CreditCard, Loader2, ScanFace, ScanLine, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { Turn } from "@/lib/identity/review/liveness";
import { cn } from "@/lib/utils/cn";
import { scanIdentityDocument, type ScannedDetails } from "@/server/actions/identity-scan";
import { submitManualVerificationAction } from "@/server/actions/manual-verification";
import type { CameraProblem } from "./camera";
import { CameraHelp } from "./camera-help";
import { appendDetails, DetailsFields, detailsComplete, NO_DETAILS, type IdDetails } from "./details-fields";
import { DocumentReading } from "./document-reading";
import { DocumentScanner } from "./document-scanner";
import { FaceScanner, type FaceScan } from "./face-scanner";
import { faceTracker } from "./face-tracker";

type Step = "intro" | "document" | "details" | "face" | "sending" | "retake" | "done";
const STEPS: Array<[Step[], string]> = [
  [["document", "details"], "Scan ID"],
  [["face"], "Scan face"],
  [["sending", "retake", "done"], "Finish"],
];
const UNREAD: ScannedDetails = { country: null, number: null, expires: null, rotation: 0, boxes: [], nameFound: false };

/** The guided scan: ID, then face, then one tap to send. */
export function LiveScan({ turns, countries, onUpload }: { turns: Turn[]; countries: Array<{ code: string; name: string }>; onUpload: () => void }) {
  const [step, setStep] = useState<Step>("intro");
  const [passport, setPassport] = useState(false);
  const [consented, setConsented] = useState(false);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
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

  const readPhoto = useCallback(async (file: File) => {
    setPhoto({ file, url: URL.createObjectURL(file) });
    setReading(null);
    setStep("details");
    // Fetched while the ID is being read, so the face scan starts at once.
    void faceTracker().catch(() => {});
    const data = new FormData();
    data.set("document", file);
    const found = await scanIdentityDocument(data).catch(() => UNREAD);
    setDetails({ country: found.country ?? "", number: found.number ?? "", expires: found.expires ?? "", noExpiry: false });
    setReading(found);
  }, []);

  async function send(anyway: boolean) {
    if (!photo || !scan.current) return;
    setStep("sending");
    setError(null);
    const data = new FormData();
    data.set("document", photo.file);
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

  if (problem) {
    return <CameraHelp problem={problem} onUpload={onUpload} onRetry={() => setProblem(null)} />;
  }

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
            <li className="flex gap-3"><ScanLine className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>Scan your ID.</strong> We read the details for you.</span></li>
            <li className="flex gap-3"><ScanFace className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>Scan your face.</strong> Look at the camera, then turn your head when asked.</span></li>
            <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" /><span><strong>A person decides.</strong> Your photos and ID details are stored encrypted, and deleted after the decision.</span></li>
          </ul>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">What will you scan?</legend>
            <div className="grid grid-cols-2 gap-2">
              {([[false, "ID card or licence"], [true, "Passport"]] as const).map(([value, label]) => (
                <button key={label} type="button" aria-pressed={passport === value} onClick={() => setPassport(value)}
                  className={cn("flex min-h-14 items-center gap-2 rounded-lg border p-3 text-left text-sm font-medium", passport === value ? "border-primary bg-primary/5" : "border-border")}>
                  <CreditCard className="size-5 shrink-0" /> {label}
                </button>
              ))}
            </div>
          </fieldset>

          <Label className="flex items-start gap-2.5 text-sm font-normal">
            <Checkbox checked={consented} onCheckedChange={(v) => setConsented(v === true)} className="mt-0.5" />
            <span>
              I agree to my ID and face being scanned and compared by software to verify my identity. Face data isn&apos;t kept.
              The result stays, with a scrambled code of my ID number so one ID can&apos;t be used on two accounts.
            </span>
          </Label>

          <div className="space-y-2">
            <Button type="button" variant="violet" className="h-12 w-full" disabled={!consented} onClick={() => setStep("document")}>
              <ScanLine className="size-4" /> Start scan
            </Button>
            <button type="button" onClick={onUpload} className="block min-h-10 w-full text-center text-sm text-muted-foreground underline">My camera doesn&apos;t work</button>
          </div>
        </div>
      ) : null}

      {step === "document" ? (
        <>
          <p className="text-sm text-muted-foreground">
            Lay the side with your photo on a plain, contrasting surface. It captures by itself.
          </p>
          <DocumentScanner passport={passport} onPhoto={(f) => void readPhoto(f)} onProblem={setProblem} />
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
              <DetailsFields value={details} onChange={setDetails} countries={countries} />
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="h-12" onClick={() => setStep("document")}>Scan again</Button>
                <Button type="button" variant="violet" className="h-12 flex-1" disabled={!detailsComplete(details)} onClick={() => setStep("face")}>These are right</Button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {step === "face" ? <FaceScanner turns={turns} onDone={(s) => { scan.current = s; void send(false); }} onProblem={setProblem} /> : null}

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
            <Button type="button" onClick={() => setStep("face")}>Scan face again</Button>
            <Button type="button" variant="outline" onClick={() => setStep("document")}>Scan ID again</Button>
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
