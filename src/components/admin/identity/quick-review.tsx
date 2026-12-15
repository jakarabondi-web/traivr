"use client";

/* eslint-disable @next/next/no-img-element -- private images, must not pass through Next's optimizer cache */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, CheckCircle2, Search, X } from "lucide-react";

import { TurnFrames } from "@/components/admin/identity/turn-frames";
import { PhotoViewer } from "@/components/admin/identity/photo-viewer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { loadPhoto } from "@/lib/identity/review/compare-faces";
import { REJECTION_REASONS } from "@/lib/identity/review/reasons";
import { decideQuick, leaveReviews, nextQuickCard, setAside, type QuickCard } from "@/server/actions/identity-review";

type Ready = { card: QuickCard; doc: HTMLImageElement; selfie: HTMLImageElement; back: HTMLImageElement | null; faces: [string, string]; turns: QuickCard["turnFrames"] };

/** Fetched once and kept in memory: these images are never cached, so a second request would download them again. */
async function loadPrivate(url: string): Promise<HTMLImageElement> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`photo ${res.status}`);
  return loadPhoto(URL.createObjectURL(await res.blob()));
}

function forget(r: Ready) {
  for (const url of [r.doc.src, ...(r.back ? [r.back.src] : []), r.selfie.src, ...r.faces, ...r.turns.map((t) => t.url)]) URL.revokeObjectURL(url);
}

/** Nobody can compare two faces faster than this; it also stops a double tap approving the next person. */
const MIN_LOOK_MS = 1500;

async function prepare(holding: string[]): Promise<{ next: Ready | null; remaining: number }> {
  const { card, remaining } = await nextQuickCard(holding);
  if (!card) return { next: null, remaining };
  const [doc, selfie, a, b, back] = await Promise.all([
    loadPrivate(card.documentUrl),
    loadPrivate(card.selfieUrl),
    loadPrivate(card.documentFaceUrl),
    loadPrivate(card.selfieFaceUrl),
    card.documentBackUrl ? loadPrivate(card.documentBackUrl) : null,
  ]);
  const turns = await Promise.all(card.turnFrames.map(async (t) => ({ ...t, url: (await loadPrivate(t.url)).src })));
  return { next: { card, doc, selfie, back, faces: [a.src, b.src], turns }, remaining };
}

/**
 * One card per person for submissions the automatic checks found nothing
 * wrong with. The next card loads in the background, so it is there at once.
 */
export function QuickReview() {
  const router = useRouter();
  const [current, setCurrent] = useState<Ready | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "done" | "failed">("loading");
  const [remaining, setRemaining] = useState(0);
  const [decided, setDecided] = useState(0);
  const [armed, setArmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [zoomed, setZoomed] = useState<"document" | "selfie" | null>(null);
  const held = useRef<string[]>([]);
  const upcoming = useRef<ReturnType<typeof prepare> | null>(null);

  const show = useCallback(async (job: ReturnType<typeof prepare>) => {
    setState("loading");
    setArmed(false);
    try {
      const { next, remaining: left } = await job;
      setRemaining(left);
      if (!next) return setState("done");
      setCurrent(next);
      setState("ready");
      const following = prepare([next.card.userId]);
      // Reported when it is this card's turn, not now.
      held.current = [next.card.userId];
      following.then(
        (r) => r.next && held.current.push(r.next.card.userId),
        () => {}
      );
      upcoming.current = following;
    } catch {
      setState("failed");
    }
  }, []);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void Promise.resolve().then(() => show(prepare([])));
  }, [show]);

  useEffect(
    () => () => {
      void leaveReviews(held.current).catch(() => {});
    },
    []
  );

  useEffect(() => {
    if (state !== "ready") return;
    const timer = setTimeout(() => setArmed(true), MIN_LOOK_MS);
    return () => clearTimeout(timer);
  }, [state, current]);

  function advance() {
    if (current) forget(current);
    setRejecting(false);
    setReason("");
    setZoomed(null);
    setError(null);
    const job = (upcoming.current ?? prepare([])).then((r) => (r.next ? r : prepare([])));
    upcoming.current = null;
    void show(job);
  }

  async function decide(approve: boolean) {
    if (!current || saving) return;
    setSaving(true);
    setError(null);
    try {
      const userId = current.card.userId;
      const result = await decideQuick(approve ? { approve: true, userId } : { approve: false, userId, reason });
      if (!result.ok) return setError(result.message);
      setDecided((n) => n + 1);
      advance();
    } catch {
      setError("That didn't save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function lookCloser() {
    if (!current) return;
    await setAside(current.card.userId).catch(() => {});
    router.push(`/admin/identity/${current.card.userId}`);
  }

  if (state === "done") {
    return (
      <div className="space-y-4 rounded-xl border border-border bg-surface p-8 text-center">
        <CheckCircle2 className="mx-auto size-10 text-success" />
        <div>
          <p className="text-lg font-semibold">Quick review finished</p>
          <p className="text-sm text-muted-foreground">
            {decided > 0 ? `You decided ${decided}. ` : ""}Anything left needs a closer look or is open with a colleague.
          </p>
        </div>
        <Button asChild><Link href="/admin/identity">Back to ID checks</Link></Button>
      </div>
    );
  }

  if (state === "failed") {
    return (
      <div className="space-y-3 rounded-xl border border-border bg-surface p-6">
        <p className="text-sm text-destructive">The photos couldn&apos;t be loaded. Check your connection.</p>
        <Button onClick={() => void show(prepare([]))}>Try again</Button>
      </div>
    );
  }

  if (!current || state === "loading") {
    return <p role="status" className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted-foreground">Loading the next person…</p>;
  }

  const { card, doc, selfie } = current;
  return (
    <div className="space-y-3">
      <div className="space-y-4 rounded-xl border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-semibold">{card.name}</h1>
          <span className="shrink-0 text-sm text-muted-foreground">{remaining} left</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <img src={current.faces[0]} alt="Face on the ID" className="w-full rounded-md border border-border" />
          <img src={current.faces[1]} alt="Face in the selfie" className="w-full rounded-md border border-border" />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <PhotoButton label={current.back ? "ID front and back" : "ID"} onClick={() => setZoomed("document")}><Still photo={doc} rotation={card.documentRotation} label="ID photo" /></PhotoButton>
          <PhotoButton label="Live scan" onClick={() => setZoomed("selfie")}>
            <span className="grid aspect-[4/3] grid-cols-2 gap-1 overflow-hidden rounded-md border border-border bg-muted">
              {current.turns.map((t) => <img key={t.url} src={t.url} alt={`Head turned to their ${t.turn}`} className="size-full object-cover" />)}
            </span>
          </PhotoButton>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <div className="col-span-2"><dt className="text-xs text-muted-foreground">ID number</dt><dd className="break-all font-mono text-lg font-semibold">{card.number}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Issued by</dt><dd>{card.country}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Expires</dt><dd>{card.expires ? new Date(`${card.expires}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "No expiry date"}</dd></div>
        </dl>
      </div>

      {error ? <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}

      <div className="sticky bottom-0 space-y-2 bg-background/95 py-3">
        {rejecting ? (
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <p className="text-sm font-medium">What should the trainer fix?</p>
            <div className="flex flex-wrap gap-2">
              {REJECTION_REASONS.map(([label, message]) => (
                <Button key={label} type="button" size="sm" variant={reason === message ? "default" : "outline"} onClick={() => setReason(message)}>{label}</Button>
              ))}
            </div>
            <Textarea aria-label="Message to the trainer" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Choose a reason or write your own. The trainer sees this." />
            <div className="flex gap-2">
              <Button type="button" variant="destructive" disabled={saving || reason.trim().length < 10} onClick={() => void decide(false)}>{saving ? "Saving…" : "Reject and notify"}</Button>
              <Button type="button" variant="ghost" disabled={saving} onClick={() => setRejecting(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-center text-xs text-muted-foreground">
              Approve only if it&apos;s the same person, the name and number match the ID, and the live scan shows a real person.
            </p>
            <div className="grid grid-cols-[1fr_1fr_1.6fr] gap-2">
              <Button type="button" variant="outline" className="h-12" disabled={saving} onClick={() => setRejecting(true)}><X className="size-4" /> Reject</Button>
              <Button type="button" variant="outline" className="h-12" disabled={saving} onClick={() => void lookCloser()}><Search className="size-4" /> Open</Button>
              <Button type="button" variant="violet" className="h-12" disabled={saving || !armed} onClick={() => void decide(true)}><Check className="size-4" /> {saving ? "Saving…" : "Approve"}</Button>
            </div>
          </>
        )}
      </div>

      <Dialog open={zoomed !== null} onOpenChange={(open) => !open && setZoomed(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>{zoomed === "selfie" ? "Live face scan" : `ID of ${card.name}`}</DialogTitle></DialogHeader>
          {zoomed === "document" ? <div className="space-y-3"><PhotoViewer photo={doc} label="ID photo" startRotation={card.documentRotation} />{current.back ? <PhotoViewer photo={current.back} label="Back of the ID" /> : null}</div> : null}
          {zoomed === "selfie" ? <div className="space-y-3"><TurnFrames frames={current.turns} /><PhotoViewer photo={selfie} label="Selfie" /></div> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PhotoButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="space-y-1 text-left">
      {children}
      <span className="block text-xs text-muted-foreground">{label} · tap to enlarge</span>
    </button>
  );
}

/** A photo the right way up, fitted to its box. */
function Still({ photo, rotation, label }: { photo: HTMLImageElement; rotation: number; label: string }) {
  const turned = rotation % 180 !== 0;
  const ratio = photo.naturalWidth / photo.naturalHeight;
  return (
    <span className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-md border border-border bg-muted">
      <img
        src={photo.src}
        alt={label}
        className="max-w-none object-contain"
        style={
          turned
            ? // Sized so the turned photo fits a 4:3 box either way.
              { width: `${Math.min(75, 100 * ratio)}%`, aspectRatio: ratio, transform: `rotate(${rotation}deg)` }
            : { width: "100%", height: "100%", transform: `rotate(${rotation}deg)` }
        }
      />
    </span>
  );
}
