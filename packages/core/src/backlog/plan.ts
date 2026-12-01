/** Heading of the section that holds one run's verification plan in a task's Implementation Plan. */
export const runPlanHeading = (runId: number): string => `## Run ${runId} verification plan`;

/** A section ends at the next heading of level 1 or 2; deeper headings belong to the section's body. */
const SECTION_END = /^#{1,2} /m;

/**
 * The text to store as a task's Implementation Plan after a run: this run's plan under its own
 * heading. When the text already has a section for the same run, that section's body is replaced;
 * otherwise the section is appended. Everything outside factory's run sections is kept unchanged.
 */
export function mergeRunPlan(existing: string | null | undefined, runId: number, plan: string): string {
  const current = existing ?? "";
  const heading = runPlanHeading(runId);
  const section = `${heading}\n\n${plan.trim()}`;
  const start = findHeadingLine(current, heading);
  if (start < 0) {
    const kept = current.trimEnd();
    return kept ? `${kept}\n\n${section}` : section;
  }
  const rest = current.slice(start + heading.length);
  const end = rest.search(SECTION_END);
  const tail = end < 0 ? "" : rest.slice(end);
  return `${current.slice(0, start)}${section}${tail ? `\n\n${tail}` : ""}`;
}

/** Offset of the first line that is exactly `heading`, or -1. */
function findHeadingLine(text: string, heading: string): number {
  let offset = 0;
  for (const line of text.split("\n")) {
    if (line.trimEnd() === heading) return offset;
    offset += line.length + 1;
  }
  return -1;
}
