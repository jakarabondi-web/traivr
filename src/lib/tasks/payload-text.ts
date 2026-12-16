/** Conversations and lists read as text; anything else structured shows as JSON. */
export function payloadText(value: unknown): string {
  if (value === undefined || value === null) return "—";
  if (Array.isArray(value)) {
    const turns = value.every((v) => v && typeof v === "object" && "role" in v && "content" in v);
    if (turns) return value.map((v: { role: unknown; content: unknown }) => `${String(v.role).toUpperCase()}\n${String(v.content)}`).join("\n\n");
    if (value.every((v) => typeof v === "string")) return value.map((v, i) => `${i + 1}. ${v}`).join("\n\n");
  }
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}
