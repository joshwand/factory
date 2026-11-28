import type { TaskDetail } from "../backlog/schemas.js";

function items(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((i: { text?: unknown } | null) => (typeof i?.text === "string" ? i.text : ""))
    .filter((t) => t.length > 0);
}

/** Minimal implement prompt: title, description and acceptance criteria. */
export function buildImplementPrompt(task: TaskDetail, resumeNote?: string): string {
  const lines = [`Implement ${task.id}: ${task.title}`, ""];
  if (task.description) lines.push("## Description", task.description, "");
  const criteria = items((task as Record<string, unknown>).acceptanceCriteria);
  if (criteria.length) lines.push("## Acceptance criteria", ...criteria.map((c, i) => `${i + 1}. ${c}`), "");
  lines.push(
    "Factory owns task status and notes: do not edit task files or run `backlog` commands.",
    "Commit your work on the current branch at checkpoints and finish with a short summary of what changed, what you verified and what is left.",
  );
  if (resumeNote) lines.push("", resumeNote);
  return lines.join("\n");
}
