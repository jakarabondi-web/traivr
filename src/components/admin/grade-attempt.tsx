"use client";

import { useActionState, useState } from "react";

import { gradeAttempt, type ActionState } from "@/server/actions/grade-assessment";
import { Languages } from "lucide-react";

import { writtenInEnglish } from "@/lib/utils/written-in-english";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";

const initialState: ActionState = { status: "idle" };

/**
 * Opens the answer in Google Translate, set to English. A link rather than
 * an API call on purpose: it needs no key and costs nothing, and the answer
 * only leaves the site when a reviewer chooses to press it.
 */
function translateUrl(text: string) {
  return `https://translate.google.com/?sl=auto&tl=en&op=translate&text=${encodeURIComponent(text.slice(0, 4500))}`;
}

export function GradeAttemptActions({
  attemptId, candidateName, answers,
}: {
  attemptId: string;
  candidateName: string;
  answers: { prompt: string; answer: string }[];
}) {
  const [state, formAction, pending] = useActionState(gradeAttempt, initialState);
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="violet">Grade</Button></DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Grade written answers — {candidateName}</DialogTitle>
          <DialogDescription>
            The auto-graded section already passed. Judge the written answers on reasoning, not
            length or polish.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-72 space-y-4 overflow-y-auto">
          {answers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No written answers recorded.</p>
          ) : answers.map((a, i) => (
            <div key={i} className="rounded-lg border border-border p-3">
              <p className="text-xs font-medium text-muted-foreground">{a.prompt}</p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm">{a.answer || <span className="text-muted-foreground">No answer given.</span>}</p>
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
            </div>
          ))}
        </div>

        <form action={formAction} className="space-y-3">
          <input type="hidden" name="attemptId" value={attemptId} />
          <Textarea name="note" rows={2} placeholder="Feedback for the candidate (optional)" />
          {state.status === "error" && state.message ? (
            <p className="text-sm text-destructive">{state.message}</p>
          ) : null}
          <DialogFooter>
            <Button type="submit" name="pass" value="false" variant="outline" disabled={pending}>
              Fail
            </Button>
            <Button type="submit" name="pass" value="true" variant="violet" disabled={pending}>
              {pending ? "Saving…" : "Pass"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
