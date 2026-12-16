import { prisma } from "@/lib/db/prisma";
import { annotatorId } from "@/server/services/delivery";
import { serializeSubmission } from "@/lib/api/serializers";
import {
  apiError,
  apiOk,
  authenticateApiRequest,
  enumFilter,
  isFailure,
  pagination,
  projectForKey,
  REVIEW_DECISIONS,
} from "@/server/services/api-auth";

/**
 * GET /api/v1/submissions?project_id=… — retrieve completed work.
 *
 * Poll with `reviewed_since`, not `since`: work can be accepted long after it
 * was submitted, and `since` would step over it.
 *
 * `decision=APPROVED` is the filter most clients want: unreviewed work has
 * not passed quality control and should not be trained on.
 */
export async function GET(request: Request) {
  const ctx = await authenticateApiRequest(request);
  if (isFailure(ctx)) return ctx.response;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("project_id");
  if (!projectId) return apiError(400, "missing_parameter", "project_id is required.");

  const project = await projectForKey(projectId, ctx);
  if (!project) return apiError(404, "not_found", "Project not found.");

  const { limit, offset } = pagination(url);
  const since = url.searchParams.get("since");

  const decision = enumFilter(url.searchParams.get("decision"), REVIEW_DECISIONS, "decision");
  if (isFailure(decision)) return decision.response;

  const dates: Record<"since" | "reviewed_since", Date | undefined> = { since: undefined, reviewed_since: undefined };
  for (const name of ["since", "reviewed_since"] as const) {
    const raw = name === "since" ? since : url.searchParams.get(name);
    if (!raw) continue;
    const parsedDate = new Date(raw);
    if (Number.isNaN(parsedDate.getTime())) return apiError(400, "invalid_parameter", `${name} must be an ISO 8601 timestamp.`);
    dates[name] = parsedDate;
  }
  const reviewedSince = dates.reviewed_since;
  const includeGold = url.searchParams.get("include_gold") === "true";

  const where = {
    task: { projectId: project.id, ...(includeGold ? {} : { isGold: false }) },
    AND: [
      // A lead reviewer's ruling decides, wherever there is one.
      ...(decision.value
        ? [{ OR: [{ adjudication: { status: "RESOLVED" as const, finalDecision: decision.value } }, { adjudication: null, reviews: { some: { decision: decision.value } } }] }]
        : []),
      ...(reviewedSince
        ? [{ OR: [{ reviews: { some: { createdAt: { gt: reviewedSince } } } }, { adjudication: { adjudicatedAt: { gt: reviewedSince } } }] }]
        : []),
    ],
    ...(dates.since ? { submittedAt: { gt: dates.since } } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.taskSubmission.findMany({
      where,
      include: {
        task: { select: { id: true, projectId: true, externalRef: true, isGold: true } },
        adjudication: { select: { status: true, finalDecision: true, adjudicatedAt: true } },
        reviews: {
          select: {
            decision: true,
            createdAt: true,
            scores: { select: { category: true, score: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { submittedAt: "asc" },
      take: limit,
      skip: offset,
    }),
    prisma.taskSubmission.count({ where }),
  ]);

  return apiOk({
    data: rows.map((row) => serializeSubmission(row, annotatorId(ctx.organizationId, row.submittedById))),
    pagination: { total, limit, offset, has_more: offset + rows.length < total },
  });
}
