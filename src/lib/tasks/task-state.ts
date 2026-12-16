import type { TaskStatus } from "@prisma/client";

/** Where one person's work on a task has got to. */
export type WorkState = "open" | "submitted" | "revision" | "escalated" | "approved" | "rejected";

/** This many rejected tries beyond what's needed, and the task itself is probably the problem. */
export const SPARE_TRIES = 2;

/**
 * A task's status, worked out from everyone's work on it. UNASSIGNED means
 * "can be handed out": a rejected try doesn't use up a place, so the client
 * still gets the answer they asked for.
 */
export function taskStatusFor(states: WorkState[], peopleNeeded: number): TaskStatus {
  const has = (s: WorkState) => states.includes(s);
  const rejected = states.filter((s) => s === "rejected").length;
  const live = states.length - rejected;
  if (has("escalated")) return "ESCALATED";
  if (live < peopleNeeded) return rejected >= peopleNeeded + SPARE_TRIES ? "REJECTED" : "UNASSIGNED";
  if (has("submitted")) return "SUBMITTED";
  if (has("revision")) return "REVISION_REQUESTED";
  if (has("open")) return "ASSIGNED";
  return "APPROVED";
}
