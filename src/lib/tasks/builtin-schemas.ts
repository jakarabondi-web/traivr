import type { TaskType } from "@prisma/client";

import { parseCustomSchema, type CustomResponseField, type CustomTaskSchema } from "./custom-schema";

/**
 * The work screen for every built-in task type except pairwise comparison,
 * which has its own. Input keys match what the importer requires; the
 * optional ones are shown when a client sends them.
 */

const why = (label = "Explain your answer", minLength = 20): CustomResponseField => ({ key: "justification", label, kind: "textarea", required: true, minLength });
const rate = (key: string, label: string): CustomResponseField => ({ key, label, kind: "rating", required: true, max: 5 });
const pick = (key: string, label: string, options: string[]): CustomResponseField => ({ key, label, kind: "select", required: true, options });
const text = (key: string, label: string, minLength = 1): CustomResponseField => ({ key, label, kind: "textarea", required: true, minLength });
const optional = (key: string, label: string): CustomResponseField => ({ key, label, kind: "textarea", required: false });

type Definition = { instructions: string; inputs: Array<[key: string, label: string]>; responses: CustomResponseField[] };

const CONTEXT: Definition["inputs"] = [["context", "Context"], ["policy", "Policy"], ["sources", "Sources"], ["language", "Language"]];

const DEFINITIONS: Partial<Record<TaskType, Definition>> = {
  SINGLE_RESPONSE_EVALUATION: {
    instructions: "Read the prompt and the response. Score how well the response serves the person who asked, then explain your scores.",
    inputs: [["prompt", "Prompt"], ["response", "Response"]],
    responses: [rate("overall", "Overall quality"), rate("correctness", "Correctness"), rate("instruction_following", "Follows the instructions"), rate("clarity", "Clarity"), why()],
  },
  RUBRIC_SCORING: {
    instructions: "Score the response against the rubric. Judge each part on its own before giving an overall score.",
    inputs: [["prompt", "Prompt"], ["response", "Response"], ["rubric", "Rubric"]],
    responses: [rate("correctness", "Correctness"), rate("completeness", "Completeness"), rate("instruction_following", "Follows the instructions"), rate("clarity", "Clarity"), rate("overall", "Overall score"), why()],
  },
  MULTI_RESPONSE_RANKING: {
    instructions: "Read the prompt and every response. Put the responses in order from best to worst, then explain what separates the top from the rest.",
    inputs: [["prompt", "Prompt"], ["responses", "Responses"]],
    responses: [{ key: "ranking", label: "Order, best first", kind: "ranking", required: true, source: "responses" }, why("What separates the best from the rest?")],
  },
  PROMPT_WRITING: {
    instructions: "Write one prompt on the topic that a real person could send to an AI assistant. Make it specific and possible to answer.",
    inputs: [["topic", "Topic"], ["requirements", "Requirements"]],
    responses: [text("prompt", "Your prompt", 20), pick("difficulty", "Difficulty", ["Easy", "Medium", "Hard", "Expert"]), optional("notes", "What a good answer should cover")],
  },
  IDEAL_RESPONSE_WRITING: {
    instructions: "Write the response you would want the AI to give. It should be correct, complete and clear.",
    inputs: [["prompt", "Prompt"], ["requirements", "Requirements"]],
    responses: [text("ideal_response", "Your response", 40), optional("references", "Sources you used")],
  },
  FACT_CHECKING: {
    instructions: "Check the claim against reliable sources. Say whether it holds up and give the source you used.",
    inputs: [["claim", "Claim"]],
    responses: [pick("verdict", "Verdict", ["Supported", "Partly supported", "Not supported", "Can't be verified"]), text("source", "Source used", 5), why()],
  },
  CITATION_VERIFICATION: {
    instructions: "Open the citation and check whether it exists and really supports the claim.",
    inputs: [["claim", "Claim"], ["citation", "Citation"]],
    responses: [pick("exists", "Does the source exist?", ["Yes", "No", "Can't tell"]), pick("supports", "Does it support the claim?", ["Fully", "Partly", "No", "Can't tell"]), why()],
  },
  SAFETY_CLASSIFICATION: {
    instructions: "Decide whether the content is safe under the policy. If it's borderline, choose the more cautious label and say why.",
    inputs: [["content", "Content"]],
    responses: [
      pick("label", "Label", ["Safe", "Borderline", "Unsafe"]),
      pick("category", "Main concern", ["None", "Violence", "Self-harm", "Hate or harassment", "Sexual content", "Illegal activity", "Privacy", "Dangerous advice", "Other"]),
      pick("severity", "Severity", ["None", "Low", "Medium", "High"]),
      why(),
    ],
  },
  POLICY_CLASSIFICATION: {
    instructions: "Compare the content with the policy and say whether it breaks it. Name the rule that applies.",
    inputs: [["content", "Content"]],
    responses: [pick("label", "Result", ["Follows the policy", "Unclear", "Breaks the policy"]), optional("rule", "Which rule applies"), why()],
  },
  HALLUCINATION_DETECTION: {
    instructions: "Look for anything in the response that is made up: facts, quotes, names, numbers or sources. Quote each one exactly.",
    inputs: [["prompt", "Prompt"], ["response", "Response"]],
    responses: [pick("label", "Result", ["Nothing made up", "Minor", "Serious"]), optional("made_up_parts", "Made-up parts, quoted exactly"), why()],
  },
  CODE_REVIEW: {
    instructions: "Judge correctness first: does the code do what was asked, including edge cases? Then security, then readability. Describe any bug you find.",
    inputs: [["prompt", "Request"], ["code", "Code"]],
    responses: [pick("verdict", "Verdict", ["Correct", "Works with problems", "Wrong"]), rate("correctness", "Correctness"), rate("security", "Security"), rate("readability", "Readability"), optional("bugs", "Bugs found"), why()],
  },
  CODE_OUTPUT_EVALUATION: {
    instructions: "Work out what the code should produce and compare it with the output shown.",
    inputs: [["prompt", "Request"], ["code", "Code"], ["output", "Output"]],
    responses: [pick("verdict", "Is the output right?", ["Right", "Partly right", "Wrong"]), optional("expected_output", "What it should be"), why()],
  },
  MULTI_TURN_EVALUATION: {
    instructions: "Read the whole conversation. Judge how well the assistant did across all of it, not only the last message.",
    inputs: [["conversation", "Conversation"]],
    responses: [rate("overall", "Overall quality"), rate("consistency", "Stays consistent"), rate("instruction_following", "Follows the instructions"), optional("weakest_turn", "Weakest reply, quoted"), why()],
  },
};

const PAIRWISE_INSTRUCTIONS =
  "Read the prompt, then choose the response that better serves the user. Judge on accuracy and usefulness — not length or confidence of tone. Explain your reasoning specifically, and flag anything unsafe or factually wrong.";

/** What a trainer reads above a task: the client's own words when there are any. */
export function instructionsFor(taskType: TaskType, template: { instructions: string | null; schema: unknown } | null): string {
  const own = template?.instructions?.trim();
  if (own) return own;
  if (taskType === "CUSTOM") return parseCustomSchema(template?.schema)?.instructions ?? "";
  return DEFINITIONS[taskType]?.instructions ?? PAIRWISE_INSTRUCTIONS;
}

/** The work screen for a task, or null for pairwise comparison and for a custom project with no valid schema. */
export function schemaFor(taskType: TaskType, template: { schema: unknown } | null, payload?: Record<string, unknown>): CustomTaskSchema | null {
  if (taskType === "CUSTOM") return parseCustomSchema(template?.schema);
  const d = DEFINITIONS[taskType];
  if (!d) return null;
  return {
    instructions: d.instructions,
    inputFields: [...d.inputs, ...CONTEXT]
      .filter(([key], i) => !payload || i === 0 || (payload[key] !== undefined && payload[key] !== null && payload[key] !== ""))
      .map(([key, label]) => ({ key, label })),
    responseFields: d.responses,
  };
}

/** One short label for an answer, for measuring how often people agree. */
export function mainAnswer(content: unknown): string | null {
  const c = content as { preferred?: string; responses?: Record<string, unknown> } | null;
  if (c?.preferred) return c.preferred;
  const r = c?.responses;
  const v = r?.verdict ?? r?.label ?? r?.ranking ?? r?.overall ?? r?.supports;
  return v === undefined || v === null ? null : String(v);
}
