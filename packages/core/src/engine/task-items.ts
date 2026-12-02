import type { TaskDetail } from "../backlog/schemas.js";

/** Which checklist of a task an item belongs to. */
export type ItemKind = "ac" | "dod";

/** An acceptance criterion or definition of done item with the number the task gives it. */
export interface NumberedItem {
  kind: ItemKind;
  number: number;
  text: string;
}

interface ChecklistEntry {
  index?: number | null;
  text?: unknown;
}

/**
 * The non-empty items of one checklist with their numbers: Backlog's own `index` when it has one,
 * otherwise the 1-based position in the list. The implement prompt and the evidence step both use
 * this, so the number an agent sees is the number factory stores.
 */
export function numberItems(kind: ItemKind, entries: readonly ChecklistEntry[] | undefined): NumberedItem[] {
  const out: NumberedItem[] = [];
  for (const [position, entry] of (entries ?? []).entries()) {
    const text = typeof entry?.text === "string" ? entry.text : "";
    if (text.length === 0) continue;
    out.push({ kind, number: typeof entry?.index === "number" ? entry.index : position + 1, text });
  }
  return out;
}

/** Every acceptance criterion, then every definition of done item, of a task. */
export function taskItems(task: Pick<TaskDetail, "acceptanceCriteria" | "definitionOfDone">): NumberedItem[] {
  return [...numberItems("ac", task.acceptanceCriteria), ...numberItems("dod", task.definitionOfDone)];
}
