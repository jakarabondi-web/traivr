"use client";

import { startTransition, useEffect, useRef, useState, useTransition, useActionState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, RefreshCw, Upload } from "lucide-react";

import { beginVerification, refreshVerification, type ActionState } from "@/server/actions/verification";
import {
  submitManualVerificationAction,
  type ActionState as ManualActionState,
} from "@/server/actions/manual-verification";
import { scanIdentityDocument, type ScannedDetails } from "@/server/actions/identity-scan";
import { shrinkImage } from "@/lib/utils/shrink-image";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";

const initialState: ActionState = { status: "idle" };
const manualInitialState: ManualActionState = { status: "idle" };

export function VerificationStarter() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>(initialState);
  const [consented, setConsented] = useState(false);

  useEffect(() => {
    if (state.status === "success" && state.redirectUrl) router.push(state.redirectUrl);
  }, [state, router]);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setState(await beginVerification()));
      }}
    >
      <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
        <p className="font-medium">What we collect</p>
        <ul className="mt-2 space-y-1 text-muted-foreground">
          <li>• A photo of a government-issued ID</li>
          <li>• A short selfie video to confirm you&apos;re physically present</li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          Capture happens with our verification provider, not on this site. We receive only the
          result — we never store your ID images, selfie, or any biometric template.
        </p>
      </div>

      <Label className="flex items-start gap-2.5 text-sm font-normal">
        <Checkbox
          checked={consented}
          onCheckedChange={(v) => setConsented(v === true)}
          className="mt-0.5"
        />
        <span>
          I consent to biometric identity verification for the purpose of joining the trainer
          network, and understand my ID and selfie are processed by our verification provider.
        </span>
      </Label>

      {state.status === "error" && state.message ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}

      <Button type="submit" variant="violet" disabled={pending || !consented}>
        <ShieldCheck className="size-4" />
        {pending ? "Starting…" : "Start verification"}
      </Button>
    </form>
  );
}

/**
 * The free, human-reviewed alternative when no vendor is configured — a
 * trainer uploads an ID photo and a selfie directly, and an admin decides
 * (src/app/admin/compliance). Honest about the tradeoff: unlike the vendor
 * flow, these images ARE stored — only until reviewed, then deleted (see
 * reviewVerification in src/server/services/identity-verification.ts) —
 * and there's no automated liveness/anti-spoof check, just a human looking
 * at two photos.
 */
export function ManualVerificationUpload({
  code,
  countries,
}: {
  code: string;
  countries: Array<{ code: string; name: string }>;
}) {
  const [state, action, pending] = useActionState(submitManualVerificationAction, manualInitialState);
  const [consented, setConsented] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [noExpiry, setNoExpiry] = useState(false);
  const [number, setNumber] = useState("");
  const [expires, setExpires] = useState("");
  const [country, setCountry] = useState("");
  const [scanState, setScanState] = useState<"none" | "reading" | "done">("none");
  const [blanks, setBlanks] = useState(false);
  const latestScan = useRef(0);

  /** Fills the form from the ID. A failed read just leaves the boxes to type in. */
  async function scan(file: File) {
    const turn = ++latestScan.current;
    setScanState("reading");
    let found: ScannedDetails = { country: null, number: null, expires: null };
    try {
      const data = new FormData();
      data.set("document", await shrinkImage(file));
      found = await scanIdentityDocument(data);
    } catch {
      // Fall through with nothing found.
    }
    // A newer photo was chosen while this one was being read.
    if (turn !== latestScan.current) return;
    setNumber(found.number ?? "");
    setExpires(found.expires ?? "");
    setCountry(found.country ?? "");
    setNoExpiry(false);
    setBlanks(!found.number || !found.expires || !found.country);
    setScanState("done");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const pressed = (event.nativeEvent as SubmitEvent).submitter;
    if (pressed instanceof HTMLButtonElement && pressed.value === "anyway") data.set("sendAnyway", "true");
    setPhotoError(null);
    setPreparing(true);
    try {
      for (const field of ["document", "selfie"]) data.set(field, await shrinkImage(data.get(field) as File));
      startTransition(() => action(data));
    } catch {
      setPhotoError("We couldn't read one of those photos. Take it again, or choose a JPEG or PNG.");
    } finally {
      setPreparing(false);
    }
  }

  if (state.status === "success") {
    return <p className="text-sm text-success">{state.message}</p>;
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
        <p className="font-medium">What happens with manual review</p>
        <ul className="mt-2 space-y-1 text-muted-foreground">
          <li>• You send a photo of a government-issued ID and a selfie</li>
          <li>• Software compares the face on your ID with your selfie to help our reviewer</li>
          <li>• A person always makes the decision</li>
          <li>• Your photos and ID details are stored encrypted, and deleted once the decision is made</li>
          <li>• We don&apos;t keep face data. We keep the result and a scrambled code of your ID number, to stop one ID being used on two accounts</li>
        </ul>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="manual-document">Photo of your ID</Label>
        <p className="text-sm text-muted-foreground">We read the details from it, so you don&apos;t have to type them.</p>
        <PhotoField id="manual-document" name="document" onChosen={scan} />
      </div>

      {scanState === "reading" ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <RefreshCw className="size-4 animate-spin" /> Reading your ID…
        </p>
      ) : null}

      {scanState === "done" ? (
        <fieldset className="space-y-4 rounded-lg border border-border p-4">
          <legend className="px-1 text-sm font-medium">Check these match your ID</legend>
          {blanks ? <p className="text-sm text-warning-foreground">We couldn&apos;t read everything. Please fill in what&apos;s missing.</p> : null}
          <div className="space-y-1.5">
            <Label htmlFor="manual-number">ID number, exactly as printed</Label>
            <Input id="manual-number" name="number" required autoComplete="off" autoCapitalize="characters" value={number} onChange={(e) => setNumber(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="manual-expires">Expiry date</Label>
            <Input id="manual-expires" name="expires" type="date" required={!noExpiry} disabled={noExpiry} value={noExpiry ? "" : expires} onChange={(e) => setExpires(e.target.value)} />
            <Label className="flex min-h-8 items-center gap-2 text-sm font-normal">
              <Checkbox checked={noExpiry} onCheckedChange={(v) => setNoExpiry(v === true)} /> My ID has no expiry date
            </Label>
            <input type="hidden" name="noExpiry" value={noExpiry ? "true" : "false"} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="manual-country">Country that issued your ID</Label>
            <select id="manual-country" name="country" required value={country} onChange={(e) => setCountry(e.target.value)} className="h-10 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
              <option value="" disabled>Choose…</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </div>
        </fieldset>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="manual-selfie">Selfie holding your code</Label>
        <p className="text-sm text-muted-foreground">
          Write <strong className="font-mono text-base text-foreground">{code}</strong> on paper and hold it next to your face.
        </p>
        <PhotoField id="manual-selfie" name="selfie" />
      </div>

      <Label className="flex items-start gap-2.5 text-sm font-normal">
        <Checkbox
          checked={consented}
          onCheckedChange={(v) => setConsented(v === true)}
          className="mt-0.5"
        />
        <span>
          I consent to these photos being used to verify my identity, including comparing my face with
          my ID using software, and understand they&apos;re deleted once a team member decides.
        </span>
      </Label>
      <input type="hidden" name="consent" value={consented ? "true" : "false"} />

      {photoError || state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">{photoError ?? state.message}</p>
      ) : null}

      {state.status === "retake" && state.advice && !pending && !preparing ? (
        <div role="alert" className="space-y-3 rounded-lg border border-warning/50 bg-warning/10 p-4 text-sm">
          <p className="font-medium">Please retake {state.advice.length > 1 ? "your photos" : "this photo"}</p>
          <ul className="space-y-1 text-muted-foreground">
            {state.advice.map((line) => <li key={line}>• {line}</li>)}
          </ul>
          <p className="text-muted-foreground">
            Choose a new photo above, then submit again. If you think the photos are fine, you can{" "}
            <button type="submit" name="send" value="anyway" className="font-medium text-foreground underline">send them anyway</button>.
            A person will check them.
          </p>
        </div>
      ) : null}

      <Button type="submit" variant="violet" disabled={pending || preparing || !consented || scanState !== "done"}>
        <Upload className="size-4" />
        {pending || preparing ? "Checking your photos…" : "Submit for review"}
      </Button>
    </form>
  );
}

/** File picker that shows the photo back and warns before a poor one is sent. */
function PhotoField({ id, name, onChosen }: { id: string; name: string; onChosen?: (file: File) => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function choose(file: File | undefined) {
    setWarning(null);
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    onChosen?.(file);
    try {
      const { loadPhoto, measureQuality } = await import("@/lib/identity/review/compare-faces");
      const q = measureQuality(await loadPhoto(url));
      if (q.blurry) setWarning("This photo looks blurry. Taking it again will avoid a delay.");
      else if (q.dark) setWarning("This photo is dark. Try again in better light.");
      else if (q.bright) setWarning("This photo is too bright. Avoid flash and glare.");
    } catch {
      setWarning("We couldn't open this photo. Choose a JPEG or PNG.");
    }
  }

  return (
    <div className="space-y-2">
      <Input id={id} name={name} type="file" accept="image/jpeg,image/png,image/webp" required onChange={(e) => void choose(e.target.files?.[0])} />
      {/* eslint-disable-next-line @next/next/no-img-element -- local preview, nothing is uploaded yet */}
      {preview ? <img src={preview} alt="Your chosen photo" className="max-h-48 rounded-md border border-border" /> : null}
      {warning ? <p role="status" className="text-sm text-warning-foreground">{warning}</p> : null}
    </div>
  );
}

export function VerificationRefresher() {
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>(initialState);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setState(await refreshVerification()));
      }}
    >
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        <RefreshCw className="size-4" /> {pending ? "Checking…" : "Check status"}
      </Button>
      {state.message ? <p className="text-xs text-muted-foreground">{state.message}</p> : null}
    </form>
  );
}
