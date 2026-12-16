"use client";

import { useActionState, useEffect, useState } from "react";
import { AlertTriangle, Send } from "lucide-react";

import { submitCustomTask, type ActionState } from "@/server/actions/tasks";
import type { CustomResponseField, CustomTaskSchema } from "@/lib/tasks/custom-schema";
import { payloadText } from "@/lib/tasks/payload-text";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils/cn";

const initialState: ActionState = { status: "idle" };

/**
 * Schema-driven workspace for CUSTOM projects: renders whatever input fields
 * the client's template names from the task payload, and collects whatever
 * response fields it defines. The server action re-validates everything —
 * this component is presentation, not enforcement.
 */
export function CustomWorkspace({
  taskId,
  schema,
  payload,
  readOnly,
  existing,
}: {
  taskId: string;
  schema: CustomTaskSchema;
  payload: Record<string, unknown>;
  readOnly: boolean;
  existing?: Record<string, unknown>;
}) {
  const [state, formAction, pending] = useActionState(submitCustomTask, initialState);

  const [values, setValues] = useState<Record<string, string>>(() => {
    const base: Record<string, string> = {};
    for (const field of schema.responseFields) {
      const prior = existing?.[field.key];
      base[field.key] = prior === undefined || prior === null ? "" : String(prior);
    }
    if (typeof window === "undefined" || readOnly || existing) return base;
    try {
      const raw = window.localStorage.getItem(`traivr:draft:${taskId}`);
      if (!raw) return base;
      const saved = JSON.parse(raw) as Record<string, string>;
      for (const key of Object.keys(base)) {
        if (typeof saved[key] === "string") base[key] = saved[key];
      }
      return base;
    } catch {
      return base;
    }
  });

  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (readOnly) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [readOnly]);

  useEffect(() => {
    if (readOnly) return;
    const t = setTimeout(() => {
      localStorage.setItem(`traivr:draft:${taskId}`, JSON.stringify(values));
    }, 800);
    return () => clearTimeout(t);
  }, [taskId, values, readOnly]);

  useEffect(() => {
    if (state.status === "success") localStorage.removeItem(`traivr:draft:${taskId}`);
  }, [state.status, taskId]);

  const setValue = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }));

  const incomplete = schema.responseFields.some((f) => {
    // An unchecked boolean is a valid "no", never a blocker.
    if (!f.required || f.kind === "boolean") return false;
    const v = values[f.key]?.trim() ?? "";
    if (v === "") return true;
    if (f.kind === "ranking") return v.split(",").length < ((payload[f.source] as unknown[] | undefined)?.length ?? 0);
    if ((f.kind === "text" || f.kind === "textarea") && f.minLength) return v.length < f.minLength;
    return false;
  });

  const mins = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const secs = String(elapsed % 60).padStart(2, "0");

  return (
    <form action={formAction} className="grid gap-6 lg:grid-cols-3">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="durationSeconds" value={elapsed} />

      <div className="space-y-4 lg:col-span-2">
        {schema.inputFields.map((field) => (
          <div key={field.key} className="rounded-xl border border-border bg-card p-5">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {field.label}
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">
              {payloadText(payload[field.key])}
            </p>
          </div>
        ))}

        <div className="rounded-xl border border-border bg-card p-5">
          <p className="text-sm font-medium">Your response</p>
          <div className="mt-4 space-y-5">
            {schema.responseFields.map((field) => (
              <ResponseControl
                key={field.key}
                field={field}
                itemCount={field.kind === "ranking" && Array.isArray(payload[field.source]) ? (payload[field.source] as unknown[]).length : 0}
                value={values[field.key] ?? ""}
                readOnly={readOnly}
                onChange={(v) => setValue(field.key, v)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="sticky top-4 space-y-4">
          <div className="rounded-xl border border-border bg-card p-5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Time on task</span>
              <span className="font-mono tabular-nums">{mins}:{secs}</span>
            </div>
          </div>

          {!readOnly ? (
            <div className="space-y-2">
              {incomplete ? (
                <p className="flex items-start gap-1.5 text-xs text-warning-foreground">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                  Complete every required field before submitting.
                </p>
              ) : null}
              {state.status === "error" && state.message ? (
                <p className="text-xs text-destructive">{state.message}</p>
              ) : null}
              {state.status === "success" && state.message ? (
                <p className="text-xs text-success">{state.message}</p>
              ) : null}
              <Button type="submit" variant="violet" className="w-full" disabled={pending || incomplete}>
                <Send className="size-4" />
                {pending ? "Submitting…" : "Submit task"}
              </Button>
            </div>
          ) : (
            <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
              You&apos;ve submitted this task.
            </p>
          )}
        </div>
      </div>
    </form>
  );
}

function ResponseControl({
  field,
  itemCount,
  value,
  readOnly,
  onChange,
}: {
  field: CustomResponseField;
  /** For a ranking: how many items there are to order. */
  itemCount: number;
  value: string;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  const id = `field_${field.key}`;

  return (
    <div>
      <Label htmlFor={id}>
        {field.label}
        {!field.required ? <span className="ml-1 text-xs font-normal text-muted-foreground">(optional)</span> : null}
      </Label>

      {field.kind === "text" ? (
        <>
          <Input
            id={id}
            name={id}
            className="mt-2"
            disabled={readOnly}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          {field.minLength ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {value.trim().length} characters — at least {field.minLength} required.
            </p>
          ) : null}
        </>
      ) : null}

      {field.kind === "textarea" ? (
        <>
          <Textarea
            id={id}
            name={id}
            rows={4}
            className="mt-2"
            disabled={readOnly}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          {field.minLength ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {value.trim().length} characters — at least {field.minLength} required.
            </p>
          ) : null}
        </>
      ) : null}

      {field.kind === "select" ? (
        readOnly ? (
          // A disabled <select> silently ignores a programmatic `.value`
          // assignment in Chromium, so the read-only view renders the
          // chosen option as text instead of a disabled control.
          <p className="mt-2 text-sm">{value || "—"}</p>
        ) : (
          <select
            id={id}
            name={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="mt-2 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
          >
            <option value="">Choose…</option>
            {field.options.map((opt) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        )
      ) : null}

      {field.kind === "rating" ? (
        <div className="mt-2 flex gap-1">
          <input type="hidden" name={id} value={value} />
          {Array.from({ length: field.max }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              disabled={readOnly}
              onClick={() => onChange(String(n))}
              aria-pressed={value === String(n)}
              className={cn(
                "flex size-8 items-center justify-center rounded-md border text-sm transition-colors",
                value === String(n)
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input hover:border-primary"
              )}
            >
              {n}
            </button>
          ))}
        </div>
      ) : null}

      {field.kind === "ranking" ? (
        <div className="mt-2 space-y-2">
          <input type="hidden" name={id} value={value} />
          <p className="text-xs text-muted-foreground">
            {value ? `Best to worst: ${value.split(",").join(" › ")}` : "Tap the best one first, then the next best, and so on."}
          </p>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: itemCount }, (_, i) => String(i + 1)).map((n) => {
              const place = value ? value.split(",").indexOf(n) : -1;
              return (
                <button key={n} type="button" disabled={readOnly || place >= 0} onClick={() => onChange(value ? `${value},${n}` : n)}
                  className={cn("min-h-11 rounded-md border px-4 text-sm", place >= 0 ? "border-primary bg-primary text-primary-foreground" : "border-input hover:border-primary")}>
                  Response {n}{place >= 0 ? ` · #${place + 1}` : ""}
                </button>
              );
            })}
            {!readOnly && value ? <button type="button" onClick={() => onChange("")} className="min-h-11 px-2 text-sm underline">Start again</button> : null}
          </div>
        </div>
      ) : null}

      {field.kind === "boolean" ? (
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name={id}
            value="true"
            disabled={readOnly}
            checked={value === "true"}
            onChange={(e) => onChange(e.target.checked ? "true" : "")}
            className="size-4 rounded border-input accent-primary"
          />
          Yes
        </label>
      ) : null}
    </div>
  );
}
