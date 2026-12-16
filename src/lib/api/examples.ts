/** Ready-to-run examples, shared by the public guide and the signed-in connect page. */
export const EXAMPLES = (base: string, projectId = "YOUR_PROJECT_ID") => ({
  create: `curl -X POST ${base}/api/v1/projects \\
  -H "Authorization: Bearer $TRAIVR_KEY" -H "Content-Type: application/json" \\
  -d '{
    "name": "Chat preference, round 1",
    "domain": "General assistant",
    "task_type": "PAIRWISE_COMPARISON",
    "instructions": "Choose the reply that is more accurate and useful.",
    "pay_per_task_cents": 150,
    "budget_cents": 50000
  }'`,
  send: `curl -X POST ${base}/api/v1/tasks \\
  -H "Authorization: Bearer $TRAIVR_KEY" -H "Content-Type: application/json" \\
  -d '{
    "project_id": "${projectId}",
    "tasks": [
      {
        "external_ref": "row-1",
        "prompt": "Explain compound interest simply.",
        "response_a": "It is interest on interest...",
        "response_b": "It is a bank fee..."
      }
    ]
  }'`,
  open: `curl -X PATCH ${base}/api/v1/projects/${projectId} \\
  -H "Authorization: Bearer $TRAIVR_KEY" -H "Content-Type: application/json" \\
  -d '{ "status": "ACTIVE" }'`,
  collect: `curl "${base}/api/v1/submissions?project_id=${projectId}&decision=APPROVED" \\
  -H "Authorization: Bearer $TRAIVR_KEY"`,
  python: `import os, requests

BASE = "${base}/api/v1"
HEADERS = {"Authorization": f"Bearer {os.environ['TRAIVR_KEY']}"}

def approved(project_id, reviewed_since=None):
    """Every accepted answer, page by page."""
    offset = 0
    while True:
        r = requests.get(f"{BASE}/submissions", headers=HEADERS, timeout=30, params={
            "project_id": project_id, "decision": "APPROVED",
            "reviewed_since": reviewed_since, "limit": 200, "offset": offset})
        r.raise_for_status()
        page = r.json()
        yield from page["data"]
        if not page["pagination"]["has_more"]:
            return
        offset += 200

for row in approved("${projectId}"):
    print(row["external_ref"], row["content"]["preferred"])`,
  verify: `import crypto from "node:crypto";

// rawBody is the exact text of the request, before JSON.parse.
export function isFromTraivr(rawBody, headers, secret) {
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  const given = Buffer.from(headers["x-traivr-signature"] ?? "", "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}`,
  answer: `{
  "id": "0f6c…",
  "external_ref": "row-1",
  "annotator_id": "ann_4b1d9c20e7f3a586",
  "content": {
    "preferred": "A",
    "confidence": 4,
    "justification": "A explains it correctly with an example. B is wrong.",
    "scores": { "correctness": 5, "clarity": 4, "safety": 5 }
  },
  "review": { "decision": "APPROVED", "score": 4.5, "reviewed_at": "2026-12-16T09:30:00.000Z" },
  "submitted_at": "2026-12-16T09:12:00.000Z"
}`,
  custom: `{
  "name": "Support reply grading",
  "domain": "General assistant",
  "task_type": "CUSTOM",
  "pay_per_task_cents": 200,
  "custom_schema": {
    "instructions": "Grade the support reply against our tone guide.",
    "inputFields": [
      { "key": "customer_message", "label": "Customer message" },
      { "key": "reply", "label": "Reply" }
    ],
    "responseFields": [
      { "key": "tone", "label": "Tone", "kind": "rating", "max": 5 },
      { "key": "solved", "label": "Solves the problem?", "kind": "select", "options": ["Yes", "Partly", "No"] },
      { "key": "reason", "label": "Why?", "kind": "textarea", "minLength": 20 }
    ]
  }
}`,
});
