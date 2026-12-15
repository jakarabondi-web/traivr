"use client";

import { startTransition, useEffect, useState, useTransition, useActionState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, RefreshCw, Upload } from "lucide-react";

import { beginVerification, refreshVerification, type ActionState } from "@/server/actions/verification";
import {
  submitManualVerificationAction,
  type ActionState as ManualActionState,
} from "@/server/actions/manual-verification";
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
export function ManualVerificationUpload({ code }: { code: string }) {
  const [state, action, pending] = useActionState(submitManualVerificationAction, manualInitialState);
  const [consented, setConsented] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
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
          <li>• A team member compares them by eye and makes the decision</li>
          <li>• Both photos are stored encrypted, and deleted once the decision is made</li>
        </ul>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="manual-document">Photo of your ID</Label>
        <Input id="manual-document" name="document" type="file" accept="image/jpeg,image/png,image/webp" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="manual-selfie">Selfie holding your code</Label>
        <p className="text-sm text-muted-foreground">
          Write <strong className="font-mono text-base text-foreground">{code}</strong> on paper and hold it next to your face.
        </p>
        <Input id="manual-selfie" name="selfie" type="file" accept="image/jpeg,image/png,image/webp" required />
      </div>

      <Label className="flex items-start gap-2.5 text-sm font-normal">
        <Checkbox
          checked={consented}
          onCheckedChange={(v) => setConsented(v === true)}
          className="mt-0.5"
        />
        <span>
          I consent to submitting these images for manual identity review, and understand they&apos;re
          stored only until a team member reviews them, then deleted.
        </span>
      </Label>
      <input type="hidden" name="consent" value={consented ? "true" : "false"} />

      {photoError || state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">{photoError ?? state.message}</p>
      ) : null}

      <Button type="submit" variant="violet" disabled={pending || preparing || !consented}>
        <Upload className="size-4" />
        {pending || preparing ? "Uploading…" : "Submit for manual review"}
      </Button>
    </form>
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
