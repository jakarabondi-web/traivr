import type { ReviewSubmission } from "@/components/tasks/review-workspace";
import { prisma } from "@/lib/db/prisma";
import { instructionsFor, schemaFor } from "@/lib/tasks/builtin-schemas";
import { payloadText } from "@/lib/tasks/payload-text";
import { getOpenSimilarityFlag } from "@/server/services/plagiarism";
import { loadSubmissionForReview, ReviewError } from "@/server/services/reviews";

/** Everything the review screen shows, for trainers and staff alike. Null when this person may not review it. */
export async function reviewView(submissionId: string, reviewerId: string): Promise<{ title: string; description: string; submission: ReviewSubmission } | null> {
  let loaded;
  try {
    loaded = await loadSubmissionForReview(submissionId, reviewerId);
  } catch (err) {
    if (err instanceof ReviewError) return null;
    throw err;
  }

  const similarityFlag = await getOpenSimilarityFlag(submissionId);

  const payload = loaded.task.payload as {
    prompt?: string; responseA?: string; responseB?: string;
  };
  const content = loaded.content as {
    preferred?: string; confidence?: number; justification?: string;
    flags?: Record<string, boolean>;
  };

  // Same field names and order the trainer saw.
  const template = await prisma.taskTemplate.findFirst({ where: { projectId: loaded.task.project.id }, orderBy: { createdAt: "asc" } });
  const rawPayload = loaded.task.payload as Record<string, unknown>;
  const schema = schemaFor(loaded.task.project.taskType, template, rawPayload);
  let custom: ReviewSubmission["custom"];
  if (schema) {
    const responses = (loaded.content as { responses?: Record<string, unknown> }).responses ?? {};
    const answer = (f: (typeof schema.responseFields)[number]) => {
      const v = responses[f.key];
      if (f.kind === "boolean") return v ? "Yes" : "No";
      if (f.kind === "ranking" && Array.isArray(v)) return `Best to worst: ${v.join(" › ")}`;
      if (f.kind === "rating" && v) return `${v} / ${f.max}`;
      return payloadText(v);
    };
    custom = {
      inputs: schema.inputFields.map((f) => ({ label: f.label, value: payloadText(rawPayload[f.key]) })),
      responses: schema.responseFields.map((f) => ({ label: f.label, value: answer(f) })),
    };
  }

  const submission: ReviewSubmission = {
    id: loaded.id,
    version: loaded.version,
    durationSeconds: loaded.durationSeconds,
    submittedAt: loaded.submittedAt.toISOString(),
    prompt: payload.prompt ?? "",
    responseA: payload.responseA ?? "",
    responseB: payload.responseB ?? "",
    preferred: content.preferred,
    confidence: content.confidence,
    justification: content.justification,
    flags: content.flags,
    goldAnswer: loaded.goldAnswer ? payloadText((loaded.goldAnswer as { answer?: unknown }).answer ?? loaded.goldAnswer) : null,
    similarityFlag,
    custom,
    instructions: instructionsFor(loaded.task.project.taskType, template),
  };

  return {
    title: loaded.task.project.name,
    description: `Submission ${loaded.id.slice(0, 8)} · ${loaded.task.project.taskType.replace(/_/g, " ").toLowerCase()}`,
    submission,
  };
}
