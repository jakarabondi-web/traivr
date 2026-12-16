"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";

import { FaceCompare } from "@/components/admin/identity/face-compare";
import { TurnFrames } from "@/components/admin/identity/turn-frames";
import { PhotoViewer } from "@/components/admin/identity/photo-viewer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { compareFaces, loadPhoto, readDocumentText, type FaceComparison } from "@/lib/identity/review/compare-faces";
import { matchName, readPassportZone, suggestDocumentNumber, suggestExpiry, type NameMatch } from "@/lib/identity/review/document-text";
import { faceAdvice, type PhotoQuality } from "@/lib/identity/review/face-score";
import { REJECTION_REASONS } from "@/lib/identity/review/reasons";
import type { Precheck } from "@/lib/identity/review/triage";
import { checkIdentityDocument, decideIdentity, leaveReviews, openReview, type DecisionInput } from "@/server/actions/identity-review";

type Load<T> = { state: "working" } | { state: "done"; value: T } | { state: "failed" };
type TextResult = { name: NameMatch; missing: string[]; readable: boolean; numberSeen?: boolean };
type DeskFaces = Omit<FaceComparison, "documentQuality" | "selfieQuality"> & { documentIssue: string | null; selfieIssue: string | null };
type Tone = "good" | "warn" | "bad" | "info" | "working";
type View = "faces" | "document" | "back" | "selfie";

function qualityProblem(q: PhotoQuality): string | null {
  if (q.blurry) return "looks blurry";
  if (q.dark) return "is very dark";
  if (q.bright) return "is overexposed";
  return null;
}

const withIssues = ({ documentQuality, selfieQuality, ...rest }: FaceComparison): DeskFaces => ({
  ...rest,
  documentIssue: qualityProblem(documentQuality),
  selfieIssue: qualityProblem(selfieQuality),
});

function Finding({ tone, title, detail }: { tone: Tone; title: string; detail?: string }) {
  const Icon = { good: CheckCircle2, warn: AlertTriangle, bad: XCircle, info: Info, working: Loader2 }[tone];
  const colour = {
    good: "text-success",
    warn: "text-warning-foreground",
    bad: "text-destructive",
    info: "text-muted-foreground",
    working: "animate-spin text-muted-foreground",
  }[tone];
  return (
    <li className="flex gap-2.5 py-2.5 text-sm">
      <Icon className={`mt-0.5 size-4 shrink-0 ${colour}`} aria-hidden />
      <span>
        <span className="font-medium">{title}</span>
        {detail ? <span className="block text-muted-foreground">{detail}</span> : null}
      </span>
    </li>
  );
}

export function ReviewDesk(props: {
  userId: string;
  name: string;
  code: string;
  documentUrl: string | null;
  documentBackUrl: string | null;
  /** Kind of ID they said it is. */
  documentName: string | null;
  selfieUrl: string | null;
  /** Head-turn frames from a live scan. Empty when photos were uploaded. */
  turnFrames: Array<{ url: string; turn: "left" | "right" }>;
  countries: Array<{ code: string; name: string }>;
  /** What the trainer typed about their ID. */
  details: { country: string | null; number: string | null; expires: string | null; noExpiry: boolean } | null;
  /** Results already worked out on the server; without them this screen checks the photos itself. */
  prepared: { precheck: Precheck; documentFaceUrl: string | null; selfieFaceUrl: string | null } | null;
}) {
  const { details, prepared, turnFrames } = props;
  const live = turnFrames.length > 0;
  const { userId, name, code, documentUrl, selfieUrl } = props;
  const router = useRouter();
  const [photos, setPhotos] = useState<Load<{ doc: HTMLImageElement; selfie: HTMLImageElement }>>({ state: "working" });
  const [faces, setFaces] = useState<Load<DeskFaces>>(() =>
    prepared && (prepared.precheck.documentFaces > 0 || prepared.precheck.selfieFaces > 0)
      ? {
          state: "done",
          value: {
            ...prepared.precheck,
            documentFace: prepared.documentFaceUrl,
            selfieFace: prepared.selfieFaceUrl,
          },
        }
      : { state: "working" }
  );
  const [text, setText] = useState<Load<TextResult>>(() =>
    prepared && prepared.precheck.name !== "unreadable"
      ? {
          state: "done",
          value: {
            name: prepared.precheck.name,
            missing: prepared.precheck.missingNames,
            readable: true,
            numberSeen: details ? prepared.precheck.numberSeen : undefined,
          },
        }
      : { state: "working" }
  );
  const facesReady = useRef(faces.state === "done");
  const textReady = useRef(text.state === "done");
  const [view, setView] = useState<View>(prepared && !(prepared.documentFaceUrl && prepared.selfieFaceUrl) ? "document" : "faces");
  /** Which way up the ID is, once its text has been read. */
  const [backPhoto, setBackPhoto] = useState<Load<HTMLImageElement>>({ state: "working" });
  const [upright, setUpright] = useState<number | null>(null);

  // Left blank on purpose: where someone lives is often not who issued their
  // ID, and a wrong country would hide a reused one.
  const [country, setCountry] = useState(details?.country ?? "");
  const [number, setNumber] = useState(details?.number ?? "");
  const [numberSuggested, setNumberSuggested] = useState(false);
  const [expires, setExpires] = useState(details?.expires ?? "");
  const [expirySuggested, setExpirySuggested] = useState(false);
  const [noExpiry, setNoExpiry] = useState(details?.noExpiry ?? false);
  const [duplicates, setDuplicates] = useState<{ key: string; matches: Array<{ name: string; status: string }> } | null>(null);

  const [checks, setChecks] = useState([false, false, false, false]);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const touched = useRef({ number: Boolean(details?.number), expires: Boolean(details?.expires) || Boolean(details?.noExpiry) });
  const [heldBy, setHeldBy] = useState<string | null>(null);

  // Let colleagues know this one is being looked at.
  useEffect(() => {
    let live = true;
    const claim = () =>
      openReview(userId)
        .then((r) => live && setHeldBy(r.ok ? null : r.by || "another reviewer"))
        .catch(() => {});
    void claim();
    const keep = setInterval(claim, 4 * 60_000);
    return () => {
      live = false;
      clearInterval(keep);
      void leaveReviews([userId]).catch(() => {});
    };
  }, [userId]);

  useEffect(() => {
    let live = true;
    void (async () => {
      let doc: HTMLImageElement;
      let selfie: HTMLImageElement;
      try {
        if (!documentUrl || !selfieUrl) throw new Error("missing photo");
        [doc, selfie] = await Promise.all([loadPhoto(documentUrl), loadPhoto(selfieUrl)]);
      } catch {
        if (!live) return;
        setPhotos({ state: "failed" });
        if (!facesReady.current) setFaces({ state: "failed" });
        if (!textReady.current) setText({ state: "failed" });
        return;
      }
      if (!live) return;
      setPhotos({ state: "done", value: { doc, selfie } });

      let rotation = 0;
      let compared = false;
      if (!facesReady.current) try {
        const result = await compareFaces(doc, selfie);
        rotation = result.documentRotation;
        compared = true;
        if (!live) return;
        setFaces({ state: "done", value: withIssues(result) });
        if (!result.documentFace || !result.selfieFace) setView("document");
      } catch (err) {
        console.error("[review-desk] face comparison unavailable:", err);
        if (!live) return;
        setFaces({ state: "failed" });
        setView("document");
      }

      if (textReady.current) return;
      try {
        const compareName = (t: string) => {
          const strip = readPassportZone(t);
          return matchName(name, strip ? `${t}\n${strip.names}` : t);
        };
        const read = await readDocumentText(doc, rotation, (t) => ({ match: 2, partial: 1, none: 0 })[compareName(t).result]);
        if (!live) return;
        const raw = read.text;
        const zone = readPassportZone(raw);
        const match = compareName(raw);
        if (match.result !== "none") {
          setUpright(read.rotation);
          // Printed text settles which way is up; redo the faces if they guessed otherwise.
          if (compared && read.rotation !== rotation) {
            setFaces({ state: "working" });
            const again = await compareFaces(doc, selfie, read.rotation);
            if (live) setFaces({ state: "done", value: withIssues(again) });
          }
        }
        setText({ state: "done", value: { name: match.result, missing: match.missing, readable: raw.replace(/\W/g, "").length > 15 } });
        const foundNumber = suggestDocumentNumber(raw, zone);
        const foundExpiry = suggestExpiry(raw, zone);
        // Never overwrite what the reviewer already typed.
        if (foundNumber && !touched.current.number) {
          setNumber(foundNumber);
          setNumberSuggested(true);
        }
        if (foundExpiry && !touched.current.expires) {
          setExpires(foundExpiry);
          setExpirySuggested(true);
        }
      } catch (err) {
        console.error("[review-desk] text reader unavailable:", err);
        if (live) setText({ state: "failed" });
      }
    })();
    return () => {
      live = false;
    };
  }, [documentUrl, selfieUrl, name]);

  const { documentBackUrl } = props;
  useEffect(() => {
    if (!documentBackUrl) return;
    let live = true;
    loadPhoto(documentBackUrl).then(
      (value) => live && setBackPhoto({ state: "done", value }),
      () => live && setBackPhoto({ state: "failed" })
    );
    return () => {
      live = false;
    };
  }, [documentBackUrl]);

  const numberKey = `${country}:${number}`;
  const numberReady = country !== "" && number.replace(/[^A-Za-z0-9]/g, "").length >= 5;
  useEffect(() => {
    if (!numberReady) return;
    let live = true;
    const timer = setTimeout(() => {
      checkIdentityDocument({ userId, country, number })
        .then((r) => {
          if (live && r.ok) setDuplicates({ key: numberKey, matches: r.matches });
        })
        .catch(() => {});
    }, 500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [userId, country, number, numberReady, numberKey]);

  const matches = duplicates?.key === numberKey ? duplicates.matches : null;
  const takenBy = matches?.find((m) => m.status === "VERIFIED");
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const expired = !noExpiry && expires !== "" && expires < today;

  const face = faces.state === "done" ? faces.value : null;
  const turn = upright ?? face?.documentRotation ?? 0;
  const advice = face?.distance == null ? null : faceAdvice(face.distance);

  const missing = [
    !checks.every(Boolean) && "tick all four checks",
    !numberReady && "enter the ID number and country",
    !noExpiry && !expires && "enter the expiry date",
    expired && "this ID has expired",
    takenBy && "this ID belongs to another account",
    heldBy && `${heldBy} is reviewing this one`,
  ].filter(Boolean) as string[];

  function decide(approve: boolean) {
    setError(null);
    const tool: DecisionInput["tool"] = { face: advice ?? "unavailable", distance: face?.distance ?? null };
    const input: DecisionInput = approve
      ? { approve: true, userId, country, documentNumber: number, documentExpires: noExpiry ? null : expires, noExpiry, checks: checks as true[], tool }
      : { approve: false, userId, country: country || null, documentNumber: number || null, reason, tool };
    startSaving(async () => {
      try {
        const result = await decideIdentity(input);
        if (!result.ok) return setError(result.message);
        router.push(result.nextUserId ? `/admin/identity/${result.nextUserId}` : "/admin/identity");
      } catch {
        setError("That didn't save. Check your connection and try again.");
      }
    });
  }

  const checkLabels = [
    <>The name on the ID is <strong>{name}</strong></>,
    <>It&apos;s the same person in both photos</>,
    live ? <>The head-turn photos show the same person, in front of a camera</> : <>The paper in the selfie shows <strong className="font-mono">{code}</strong></>,
    <>The ID looks real and hasn&apos;t been edited</>,
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        <Card>
          <CardHeader><CardTitle className="text-base">Compare{props.documentName ? ` · ${props.documentName}` : ""}</CardTitle></CardHeader>
          <CardContent className="space-y-4 pb-6">
            <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-muted p-1">
              {([["faces", "Faces"], ["document", documentBackUrl ? "ID front" : "ID"], ...(documentBackUrl ? [["back", "ID back"]] : []), ["selfie", "Selfie"]] as Array<[View, string]>).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
                  className={`min-h-10 rounded-md text-sm font-medium ${view === key ? "bg-surface shadow-sm" : "text-muted-foreground"}`}>
                  {label}
                </button>
              ))}
            </div>

            {photos.state === "working" ? <p className="text-sm text-muted-foreground">Loading photos…</p> : null}
            {photos.state === "failed" ? (
              <p className="text-sm text-destructive">The photos couldn&apos;t be loaded. Refresh the page to try again.</p>
            ) : null}

            {photos.state === "done" ? (
              <>
                {view === "faces" ? (
                  face?.documentFace && face.selfieFace ? (
                    <FaceCompare documentFace={face.documentFace} selfieFace={face.selfieFace} />
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {faces.state === "working"
                        ? "Finding the faces… The first check on a device takes longer."
                        : "The faces couldn't be lined up. Compare them by eye in the ID and Selfie tabs."}
                    </p>
                  )
                ) : null}
                {view === "document" ? (
                  <PhotoViewer key={`d${turn}`} photo={photos.value.doc} label="ID photo" startRotation={turn} />
                ) : null}
                {view === "back" ? (
                  backPhoto.state === "done" ? <PhotoViewer photo={backPhoto.value} label="Back of the ID" />
                  : <p className="text-sm text-muted-foreground">{backPhoto.state === "failed" ? "The back photo couldn't be loaded. Refresh to try again." : "Loading photo…"}</p>
                ) : null}
                {view === "selfie" ? (
                  <div className="space-y-3">
                    {live ? (
                      <TurnFrames frames={turnFrames} />
                    ) : (
                      <p className="text-sm">The paper should show <strong className="font-mono text-lg">{code}</strong></p>
                    )}
                    <PhotoViewer photo={photos.value.selfie} label="Selfie" />
                  </div>
                ) : null}
              </>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Automatic checks</CardTitle></CardHeader>
          <CardContent className="pb-6">
            <ul className="divide-y divide-border" aria-live="polite">
              {faces.state === "working" ? <Finding tone="working" title="Comparing faces…" /> : null}
              {faces.state === "failed" ? <Finding tone="info" title="Face comparison isn't available" detail="Compare the photos by eye." /> : null}
              {face && advice === "alike" ? <Finding tone="good" title="The faces look alike" detail="Confirm it yourself before approving." /> : null}
              {face && advice === "unclear" ? <Finding tone="warn" title="The face match is unclear" detail="Common with old or small ID photos. Look closely at the eyes, nose and ears." /> : null}
              {face && advice === "different" ? <Finding tone="bad" title="The faces look different" detail="This can be wrong. Compare them yourself before deciding." /> : null}
              {face && !face.documentFace ? <Finding tone="warn" title="No face found on the ID" /> : null}
              {face && !face.selfieFace ? <Finding tone="warn" title="No face found in the selfie" /> : null}
              {face && face.selfieFaces > 1 ? <Finding tone="warn" title="More than one person in the selfie" /> : null}

              {prepared?.precheck.live === true ? <Finding tone="good" title="Live face scan passed" detail="They turned their head the way we asked." /> : null}
              {prepared?.precheck.live === false ? <Finding tone="warn" title="The head turns weren't confirmed" detail="Check the face-scan photos in the Selfie tab." /> : null}
              {!live ? <Finding tone="info" title="Photos were uploaded, not scanned live" detail="Take extra care with the code on the paper." /> : null}

              {prepared?.precheck.idUploaded ? <Finding tone="info" title="The ID photo was uploaded, not scanned live" detail="Look for signs of editing or a photo of a screen." /> : null}
              {prepared?.precheck.backMissing ? <Finding tone="info" title="The back of the ID wasn't sent" detail="They said it has none. Reject and ask for it if it should have one." /> : null}
              {text.state === "working" ? <Finding tone="working" title="Reading the ID…" /> : null}
              {text.state === "failed" || (text.state === "done" && !text.value.readable) ? (
                <Finding tone="info" title="The ID text couldn't be read" detail="Check the name and number by eye." />
              ) : text.state === "done" ? (
                text.value.name === "match" ? <Finding tone="good" title="The name matches the account" />
                : text.value.name === "partial" ? <Finding tone="warn" title="Only part of the name was found" detail={`Not found on the ID: ${text.value.missing.join(" ").toLowerCase()}`} />
                : <Finding tone="warn" title="The account name wasn't found on the ID" detail="It may be hard to read. Check the ID photo." />
              ) : null}

              {face?.documentIssue ? <Finding tone="warn" title={`The ID photo ${face.documentIssue}`} /> : null}
              {face?.selfieIssue ? <Finding tone="warn" title={`The selfie ${face.selfieIssue}`} /> : null}
              {text.state === "done" && text.value.numberSeen === true ? <Finding tone="good" title="The ID number was read from the photo" /> : null}
              {text.state === "done" && text.value.numberSeen === false ? <Finding tone="warn" title="The ID number wasn't found in the photo" detail="Check it against the ID before approving." /> : null}

              {expired ? <Finding tone="bad" title="This ID has expired" /> : null}
              {!numberReady ? <Finding tone="info" title="Has this ID been used before?" detail="Enter the ID number to check." />
                : matches === null ? <Finding tone="working" title="Checking for other accounts…" />
                : matches.length === 0 ? <Finding tone="good" title="No other account has used this ID" />
                : <Finding tone="bad" title="This ID was used on another account" detail={matches.map((m) => `${m.name} (${m.status === "VERIFIED" ? "verified" : m.status === "FAILED" ? "rejected" : "waiting"})`).join(", ")} />}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card className="h-fit lg:sticky lg:top-20">
        <CardHeader><CardTitle className="text-base">Decide</CardTitle></CardHeader>
        <CardContent className="space-y-5 pb-6">
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="id-country">Country that issued the ID</Label>
              <select id="id-country" value={country} onChange={(e) => setCountry(e.target.value)} className="h-10 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
                <option value="">Choose…</option>
                {props.countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="id-number">ID number</Label>
              <Input id="id-number" value={number} autoComplete="off" autoCapitalize="characters"
                onChange={(e) => { touched.current.number = true; setNumberSuggested(false); setNumber(e.target.value); }} />
              <p className="text-xs text-muted-foreground">
                {numberSuggested ? "Read from the photo. Check it against the ID. " : details?.number ? "Read from the photo. Check it against the ID. " : ""}Saved only as a scrambled code.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="id-expiry">Expiry date</Label>
              <Input id="id-expiry" type="date" value={noExpiry ? "" : expires} disabled={noExpiry}
                onChange={(e) => { touched.current.expires = true; setExpirySuggested(false); setExpires(e.target.value); }} />
              {expirySuggested && !noExpiry ? <p className="text-xs text-muted-foreground">Read from the photo. Check it against the ID.</p> : null}
              <Label className="flex min-h-8 items-center gap-2 text-sm font-normal">
                <Checkbox checked={noExpiry} onCheckedChange={(v) => setNoExpiry(v === true)} /> This ID has no expiry date
              </Label>
            </div>
          </div>

          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-medium">I checked that</legend>
            {checkLabels.map((label, i) => (
              <Label key={i} className="flex min-h-11 items-start gap-2.5 py-2 text-sm font-normal leading-snug">
                <Checkbox className="mt-0.5" checked={checks[i]} onCheckedChange={(v) => setChecks((c) => c.map((x, j) => (j === i ? v === true : x)))} />
                <span>{label}</span>
              </Label>
            ))}
          </fieldset>

          {heldBy ? (
            <p role="status" className="rounded-md bg-warning/10 p-3 text-sm">{heldBy} is reviewing this one now. You can look, but not decide.</p>
          ) : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

          {rejecting ? (
            <div className="space-y-3">
              <p className="text-sm font-medium">What should the trainer fix?</p>
              <div className="flex flex-wrap gap-2">
                {REJECTION_REASONS.map(([label, message]) => (
                  <Button key={label} type="button" size="sm" variant={reason === message ? "default" : "outline"} onClick={() => setReason(message)}>{label}</Button>
                ))}
              </div>
              <Textarea aria-label="Message to the trainer" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Choose a reason or write your own. The trainer sees this." />
              <div className="flex gap-2">
                <Button type="button" variant="destructive" disabled={saving || reason.trim().length < 10} onClick={() => decide(false)}>{saving ? "Saving…" : "Reject and notify"}</Button>
                <Button type="button" variant="ghost" disabled={saving} onClick={() => setRejecting(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex gap-2">
                <Button type="button" variant="violet" className="flex-1" disabled={saving || missing.length > 0} onClick={() => decide(true)}>{saving ? "Saving…" : "Approve"}</Button>
                <Button type="button" variant="outline" className="flex-1" disabled={saving || heldBy !== null} onClick={() => setRejecting(true)}>Reject</Button>
              </div>
              {missing.length > 0 ? <p className="text-xs text-muted-foreground">Before approving: {missing.join(", ")}.</p> : null}
            </div>
          )}
          <p className="text-xs text-muted-foreground">All photos are deleted once you decide.</p>
        </CardContent>
      </Card>
    </div>
  );
}
