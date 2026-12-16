import { TASK_STATUSES, REVIEW_DECISIONS, PROJECT_STATUSES } from "@/server/services/api-auth";

/** The public API, described once. Feeds the guide and /openapi.json. */

export type Param = { name: string; type: string; required?: boolean; text: string };
export type Endpoint = { method: "GET" | "POST" | "PATCH"; path: string; title: string; write?: boolean; query?: Param[]; body?: Param[] };

const PAGING: Param[] = [
  { name: "limit", type: "integer", text: "Rows per page. 50 unless you say otherwise, 200 at most." },
  { name: "offset", type: "integer", text: "Rows to skip." },
];

export const ENDPOINTS: Endpoint[] = [
  { method: "GET", path: "/api/v1/projects", title: "List your projects", query: [{ name: "status", type: "string", text: PROJECT_STATUSES.join(", ") }, ...PAGING] },
  {
    method: "POST", path: "/api/v1/projects", title: "Create a project", write: true,
    body: [
      { name: "name", type: "string", required: true, text: "3 to 120 characters." },
      { name: "domain", type: "string", required: true, text: "The trainers' field, such as Software engineering, Law or General assistant." },
      { name: "task_type", type: "string", required: true, text: "One of the task types below." },
      { name: "instructions", type: "string", text: "What trainers read above every task." },
      { name: "pay_per_task_cents", type: "integer", text: "Trainer pay for each accepted answer, 25 or more." },
      { name: "budget_cents", type: "integer", text: "No new tasks are handed out once this is committed." },
      { name: "trainers_needed", type: "integer", text: "How many people may join. 10 unless you say otherwise." },
      { name: "consensus_overlap", type: "integer", text: "Accepted answers wanted for each task, 1 to 9." },
      { name: "languages", type: "string[]", text: "Language codes trainers need, such as en or sw." },
      { name: "gold_task_rate", type: "number", text: "Share of hidden benchmark tasks, 0 to 0.3." },
      { name: "custom_schema", type: "object", text: "Your own work screen. Only with task_type CUSTOM." },
    ],
  },
  { method: "GET", path: "/api/v1/projects/{id}", title: "Get a project and its task counts" },
  {
    method: "PATCH", path: "/api/v1/projects/{id}", title: "Open, pause or change a project", write: true,
    body: [
      { name: "status", type: "string", text: "ACTIVE opens it, PAUSED stops new work, COMPLETED ends it. Opening a project before we've approved your company gives PENDING_SETUP, and it opens by itself on approval." },
      { name: "budget_cents", type: "integer", text: "Raise it to carry on after the budget is used up." },
      { name: "pay_per_task_cents", type: "integer", text: "Applies to work accepted from now on." },
      { name: "trainers_needed", type: "integer", text: "How many people may join." },
    ],
  },
  {
    method: "POST", path: "/api/v1/tasks", title: "Send tasks", write: true,
    body: [
      { name: "project_id", type: "string", required: true, text: "Where the tasks go." },
      { name: "tasks", type: "object[]", required: true, text: "Up to 5,000 tasks and 2 MB for each call. Fields depend on the task type." },
      { name: "dry_run", type: "boolean", text: "Check the batch without saving it." },
    ],
  },
  {
    method: "GET", path: "/api/v1/tasks", title: "List tasks and where they are",
    query: [{ name: "project_id", type: "string", required: true, text: "The project." }, { name: "status", type: "string", text: TASK_STATUSES.join(", ") }, { name: "external_ref", type: "string", text: "Find one task by your own id." }, ...PAGING],
  },
  {
    method: "GET", path: "/api/v1/submissions", title: "Collect answers",
    query: [
      { name: "project_id", type: "string", required: true, text: "The project." },
      { name: "decision", type: "string", text: `${REVIEW_DECISIONS.join(", ")}. Use APPROVED for training data.` },
      { name: "reviewed_since", type: "date-time", text: "Only answers decided after this time. Use this to poll." },
      { name: "since", type: "date-time", text: "Only answers submitted after this time." },
      { name: "include_gold", type: "boolean", text: "Include answers to benchmark tasks." },
      ...PAGING,
    ],
  },
  { method: "POST", path: "/api/v1/exports", title: "Build a file of accepted work", write: true, body: [{ name: "project_id", type: "string", text: "Everything accepted in this project." }, { name: "dataset_id", type: "string", text: "Or one dataset." }, { name: "format", type: "string", text: "jsonl or csv." }] },
  { method: "GET", path: "/api/v1/exports", title: "List exports", query: PAGING },
  { method: "GET", path: "/api/v1/exports/{id}", title: "Get one export" },
  { method: "GET", path: "/api/v1/exports/{id}/download", title: "Download the file" },
];

/** Fields each task needs, by type. Both response_a and responseA are accepted. */
export const TASK_FIELDS: Array<{ type: string; fields: string; collects: string }> = [
  { type: "PAIRWISE_COMPARISON", fields: "prompt, response_a, response_b", collects: "The better response, confidence, scores, reason, flags" },
  { type: "SINGLE_RESPONSE_EVALUATION", fields: "prompt, response", collects: "Four scores and a reason" },
  { type: "RUBRIC_SCORING", fields: "prompt, response, rubric (optional)", collects: "Five scores and a reason" },
  { type: "MULTI_RESPONSE_RANKING", fields: "prompt, responses (a list)", collects: "The order, best first, and a reason" },
  { type: "PROMPT_WRITING", fields: "topic, requirements (optional)", collects: "A new prompt and its difficulty" },
  { type: "IDEAL_RESPONSE_WRITING", fields: "prompt, requirements (optional)", collects: "A written response and sources" },
  { type: "FACT_CHECKING", fields: "claim", collects: "A verdict, the source and a reason" },
  { type: "CITATION_VERIFICATION", fields: "claim, citation", collects: "Whether it exists and supports the claim" },
  { type: "SAFETY_CLASSIFICATION", fields: "content, policy (optional)", collects: "A label, concern, severity and reason" },
  { type: "POLICY_CLASSIFICATION", fields: "content, policy (optional)", collects: "Pass or fail, the rule and a reason" },
  { type: "HALLUCINATION_DETECTION", fields: "prompt, response, sources (optional)", collects: "A label, the made-up parts and a reason" },
  { type: "CODE_REVIEW", fields: "code, prompt (optional)", collects: "A verdict, three scores, bugs and a reason" },
  { type: "CODE_OUTPUT_EVALUATION", fields: "code, output", collects: "A verdict, the right output and a reason" },
  { type: "MULTI_TURN_EVALUATION", fields: "conversation (a list of role and content)", collects: "Three scores and a reason" },
  { type: "CUSTOM", fields: "Whatever your custom_schema names", collects: "Whatever your custom_schema asks for" },
];

const jsonType = (t: string) => (t.endsWith("[]") ? { type: "array", items: { type: t.slice(0, -2) } } : t === "date-time" ? { type: "string", format: "date-time" } : { type: t });

export function openApi(base: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const inPath = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
    (paths[e.path] ??= {})[e.method.toLowerCase()] = {
      summary: e.title,
      parameters: [...inPath, ...(e.query ?? []).map((q) => ({ name: q.name, in: "query", required: Boolean(q.required), description: q.text, schema: jsonType(q.type) }))],
      ...(e.body
        ? { requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: e.body.filter((b) => b.required).map((b) => b.name), properties: Object.fromEntries(e.body.map((b) => [b.name, { ...jsonType(b.type), description: b.text }])) } } } } }
        : {}),
      responses: { [e.method === "POST" ? "201" : "200"]: { description: "Success" }, "401": { description: "Missing or invalid key" }, "404": { description: "Not found" }, "422": { description: "Something in the request isn't valid" }, "429": { description: "Too many requests" } },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Traivr API", version: "1" },
    servers: [{ url: base }],
    security: [{ key: [] }],
    components: { securitySchemes: { key: { type: "http", scheme: "bearer" } } },
    paths,
  };
}
