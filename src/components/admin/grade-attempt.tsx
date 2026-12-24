"use client";

import { useActionState, useState } from "react";
import { AlertTriangle, Languages } from "lucide-react";

import { gradeAttempt, type ActionState } from "@/server/actions/grade-assessment";
import { RUBRIC, RUBRIC_MAX, suggestResult, type AnswerFlag, type RubricKey, type RubricRatings } from "@/lib/assessments/rubric";
import { writtenInEnglish } from "@/lib/utils/written-in-english";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils/cn";

const initialState: ActionState = { status: "idle" };

/** One-click feedback lines, so applicants hear the same thing from every reviewer. */
const QUICK_FEEDBACK = [
  "Strong reasoning.",
  "Please write future answers in English.",
  "Give a specific example next time.",
  "Explain why, not only what.",
  "Answer the question that was asked.",
  "This answer was too short to judge.",
];

/**
 * Opens the answer in Google Translate, set to English. A link rather than
 * an API call on purpose: it needs no key and costs nothing, and the answer
 * only leaves the site when a reviewer chooses to press it.
 */
function translateUrl(text: string) {
  return `https://translate.google.com/?sl=auto&tl=en&op=translate&text=${encodeURIComponent(text.slice(0, 4500))}`;
}

export type GradeAnswer = { responseId: string; prompt: string; answer: string; flags: AnswerFlag[] };
type Partial = { [K in RubricKey]?: 0 | 1 | 2 };

export function GradeAttemptActions({
  attemptId, candidateName, answers, canApprove = false,
}: {
  attemptId: string;
  candidateName: string;
  answers: GradeAnswer[];
  /** Their application is open and this is the exam that counts, so passing can approve them in the same step. */
  canApprove?: boolean;
}) {
  const [state, formAction, pending] = useActionState(gradeAttempt, initialState);
  const [open, setOpen] = useState(false);
  const [ratings, setRatings] = useState<Record<string, Partial>>({});
  const [note, setNote] = useState("");

  const complete = answers.every((a) => RUBRIC.every((c) => ratings[a.responseId]?.[c.key] !== undefined));
  const result = complete && answers.length > 0 ? suggestResult(answers.map((a) => ratings[a.responseId] as RubricRatings)) : null;
  const total = (id: string) => RUBRIC.reduce((s, c) => s + (ratings[id]?.[c.key] ?? 0), 0);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="violet">Grade</Button></DialogTrigger>
      <DialogContent className="flex max-h-[92vh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>Grade written answers — {candidateName}</DialogTitle>
          <DialogDescription>
            The auto-graded section already passed. Rate each answer on the four points below. Judge
            reasoning, not length or polish.
          </DialogDescription>
        </DialogHeader>

        <form action={formAction} className="flex min-h-0 flex-1 flex-col gap-3">
          <input type="hidden" name="attemptId" value={attemptId} />
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {answers.length === 0 ? (
              <p className="text-sm text-muted-foreground">No written answers recorded.</p>
            ) : answers.map((a) => (
              <div key={a.responseId} className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium text-muted-foreground">{a.prompt}</p>
                {a.flags.length > 0 ? (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {a.flags.map((f) => (
                      <li key={f.key} className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning-foreground">
                        <AlertTriangle className="size-3" /> {f.label}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="mt-2 whitespace-pre-wrap text-sm">{a.answer || <span className="text-muted-foreground">No answer given.</span>}</p>
                {a.answer.trim() ? (
                  <a
                    href={translateUrl(a.answer)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`mt-2 inline-flex items-center gap-1 text-xs underline ${writtenInEnglish(a.answer) ? "text-muted-foreground" : "font-medium text-primary"}`}
                  >
                    <Languages className="size-3.5" />
                    {writtenInEnglish(a.answer) ? "Open in Google Translate" : "Not in English. Translate to English"}
                  </a>
                ) : null}

                <div className="mt-3 space-y-2 border-t border-border pt-3">
                  {RUBRIC.map((c) => {
                    const picked = ratings[a.responseId]?.[c.key];
                    return (
                      <fieldset key={c.key} className="grid gap-1.5 sm:grid-cols-[9.5rem_1fr] sm:items-start">
                        <legend className="contents"><span className="pt-1.5 text-xs font-medium">{c.label}</span></legend>
                        <div className="grid grid-cols-3 gap-1.5">
                          {c.levels.map((desc, level) => (
                            <label key={level} className={cn(
                              "cursor-pointer rounded-md border px-2 py-1.5 text-[11px] leading-snug transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40",
                              picked === level ? "border-primary bg-primary/10 text-foreground" : "border-input text-muted-foreground hover:bg-accent",
                            )}>
                              <input
                                type="radio" className="sr-only" value={level}
                                name={`r_${a.responseId}_${c.key}`}
                                checked={picked === level}
                                onChange={() => setRatings((r) => ({ ...r, [a.responseId]: { ...r[a.responseId], [c.key]: level as 0 | 1 | 2 } }))}
                              />
                              <span className="font-semibold text-foreground">{level}</span> · {desc}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    );
                  })}
                  <p className="text-right text-xs tabular-nums text-muted-foreground">This answer: {total(a.responseId)} of {RUBRIC_MAX}</p>
                </div>
              </div>
            ))}
          </div>

          <div aria-live="polite" className={cn(
            "rounded-md border px-3 py-2 text-sm",
            !result ? "border-border text-muted-foreground" : result.suggestion === "pass" ? "border-success/40 bg-success/10" : "border-destructive/40 bg-destructive/10",
          )}>
            {!result ? "Rate every point to see the suggested result." : (
              <><span className="font-semibold">Suggested: {result.suggestion === "pass" ? "Pass" : "Fail"}.</span> {result.reason} You decide.</>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_FEEDBACK.map((line) => (
                <button
                  key={line} type="button"
                  onClick={() => setNote((n) => (n.includes(line) ? n : `${n.trim()} ${line}`.trim()))}
                  className="rounded-full border border-input px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent"
                >
                  + {line}
                </button>
              ))}
            </div>
            <Textarea name="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Feedback for the candidate (optional). They get this by email." />
          </div>
          {state.message ? (
            <p role="status" className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-success"}>{state.message}</p>
          ) : null}
          <DialogFooter>
            <Button type="submit" name="pass" value="false" variant={result?.suggestion === "fail" ? "violet" : "outline"} disabled={pending || !complete}>
              Fail
            </Button>
            <Button type="submit" name="pass" value="true" variant={result?.suggestion === "fail" || canApprove ? "outline" : "violet"} disabled={pending || !complete}>
              {pending ? "Saving…" : "Pass"}
            </Button>
            {canApprove ? (
              <Button type="submit" name="pass" value="approve" variant={result?.suggestion === "fail" ? "outline" : "violet"} disabled={pending || !complete} title="Passes this exam and approves their application. They get the approval email.">
                Pass and approve
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
