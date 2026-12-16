"use client";

import { startTransition, useActionState, useState } from "react";
import { CheckCircle2 } from "lucide-react";

import { submitApplication, type ActionState } from "@/server/actions/applications";
import { countWords, MIN_BACKGROUND_WORDS } from "@/lib/utils/word-count";
import { CV_ACCEPT, CV_MAX_BYTES } from "@/lib/utils/cv-file";
import { LANGUAGES } from "@/lib/constants/languages";
import { COUNTRIES } from "@/lib/constants/countries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const initialState: ActionState = { status: "idle" };

/**
 * "General assistant" is a real track, not a fallback option — it has its
 * own qualification exam and readiness tasks (see prisma/seed.ts), and
 * `listAssessmentsForUser` already shows it to every applicant regardless
 * of what they pick here. Kept first and in its own optgroup so it reads as
 * an equally legitimate path, not something buried at the bottom of a list
 * of specialist fields for people who don't have one of those.
 */
export const GENERAL_DOMAIN = "General assistant";

export const SPECIALIST_DOMAINS = [
  "Software engineering",
  "Mathematics",
  "Medicine",
  "Law",
  "Finance",
  "Science",
  "Engineering",
  "Linguistics",
  "Education",
  "Writing",
  "Research",
] as const;

export const DOMAINS = [GENERAL_DOMAIN, ...SPECIALIST_DOMAINS] as const;

export function ApplicationForm({
  defaults,
}: {
  defaults: { domain?: string; headline?: string; country?: string; hoursPerWeek?: number; languages?: string[]; profileUrl?: string; cvName?: string };
}) {
  const [state, formAction, pending] = useActionState(submitApplication, initialState);
  const [headline, setHeadline] = useState(defaults.headline ?? "");
  const [cvTooBig, setCvTooBig] = useState(false);
  const wordCount = countWords(headline);
  const wordCountMet = wordCount >= MIN_BACKGROUND_WORDS;

  if (state.status === "success") {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-10 text-center">
        <CheckCircle2 className="size-8 text-success" />
        <p className="text-lg font-semibold">Application submitted</p>
        <p className="max-w-md text-sm text-muted-foreground">
          Your application is under consideration. Our team reviews every application individually
          and will get back to you shortly — we&apos;ve emailed you a confirmation.
        </p>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        // Sent by hand so an error doesn't clear what they've filled in.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }} className="space-y-5 rounded-xl border border-border bg-card p-6">
      <div className="space-y-1.5">
        <Label htmlFor="domain">What you&apos;d like to work on</Label>
        <select
          id="domain"
          name="domain"
          defaultValue={defaults.domain ?? ""}
          required
          className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
        >
          <option value="" disabled>
            Select an option
          </option>
          <optgroup label="General">
            <option value={GENERAL_DOMAIN}>General assistant — no specialist background required</option>
          </optgroup>
          <optgroup label="Specialist fields">
            {SPECIALIST_DOMAINS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </optgroup>
        </select>
        <p className="text-xs text-muted-foreground">
          This determines which qualification assessment you&apos;ll take. General assistant work
          draws on judgment, instruction-following, and clear writing rather than a specific field —
          it&apos;s a real track, not a fallback.
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="headline">Your background</Label>
        <Textarea
          id="headline"
          name="headline"
          rows={4}
          required
          value={headline}
          onChange={(e) => setHeadline(e.target.value)}
          placeholder="e.g. Senior backend engineer, 8 years in distributed systems. MSc Computer Science."
        />
        <p className={`text-xs ${wordCountMet ? "text-muted-foreground" : "text-destructive"}`}>
          {wordCount} / {MIN_BACKGROUND_WORDS} words minimum — enough for a reviewer to actually judge
          your background from, not just a title.
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="country">Country of residence</Label>
          <select
            id="country"
            name="country"
            defaultValue={defaults.country ?? ""}
            required
            className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="" disabled>
              Select a country
            </option>
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="hoursPerWeek">Available hours per week</Label>
          <Input
            id="hoursPerWeek"
            name="hoursPerWeek"
            type="number"
            min={1}
            max={60}
            required
            defaultValue={defaults.hoursPerWeek ?? 10}
          />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Languages you read and write well</legend>
        <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto rounded-md border border-input p-3">
          {LANGUAGES.map(([code, name]) => (
            <label key={code} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-input px-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent">
              <input type="checkbox" name="languages" value={code} defaultChecked={(defaults.languages?.length ? defaults.languages : ["en"]).includes(code)} className="size-4 accent-primary" />
              {name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="cv">Your CV <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id="cv" name="cv" type="file" accept={CV_ACCEPT} className="h-auto py-2" onChange={(e) => setCvTooBig((e.target.files?.[0]?.size ?? 0) > CV_MAX_BYTES)} />
        <p className={cvTooBig ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {cvTooBig ? "That file is too big. Keep it under 3 MB." : defaults.cvName ? `Attached: ${defaults.cvName}. Choose another to replace it.` : "PDF or Word, up to 3 MB. Only our reviewers see it."}
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="profileUrl">LinkedIn or portfolio link <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Input id="profileUrl" name="profileUrl" type="url" placeholder="https://linkedin.com/in/you" defaultValue={defaults.profileUrl ?? ""} />
      </div>

      {state.status === "error" && state.message ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}

      <Button type="submit" variant="violet" disabled={pending}>
        {pending ? "Submitting…" : "Submit application"}
      </Button>
    </form>
  );
}
