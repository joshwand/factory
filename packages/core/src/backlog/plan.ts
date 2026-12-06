/** Heading of the section that holds one run's verification plan in a task's Implementation Plan. */
export const runPlanHeading = (runId: number): string => `## Run ${runId} verification plan`;

/** Line that closes one run's section; factory writes it after the section's body. */
export const runPlanEndMarker = (runId: number): string => `<!-- factory:end run ${runId} plan -->`;

/** Any run section heading; it ends an earlier run section that has no end marker. */
const RUN_HEADING = /^## Run \d+ verification plan$/;
const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})/;

interface Line {
  /** Line text without its line terminator and trailing whitespace. */
  text: string;
  /** Offset of the line's first character in the whole text. */
  start: number;
  /** Offset just after the last non-whitespace character of the line. */
  end: number;
  /** True when the line is inside (or opens or closes) a fenced code block. */
  fenced: boolean;
}

/** Splits text into lines (LF or CRLF) and marks the ones that belong to fenced code blocks. */
function scanLines(text: string): Line[] {
  const lines: Line[] = [];
  let offset = 0;
  let fence: string | undefined;
  for (const raw of text.split("\n")) {
    const trimmed = raw.trimEnd();
    const open = FENCE_OPEN.exec(trimmed)?.[1];
    let fenced = fence !== undefined;
    if (fence === undefined && open !== undefined) {
      fence = open;
      fenced = true;
    } else if (fence !== undefined && open !== undefined && open[0] === fence[0] && open.length >= fence.length && trimmed.trim() === open) {
      fence = undefined;
    }
    lines.push({ text: trimmed, start: offset, end: offset + trimmed.length, fenced });
    offset += raw.length + 1;
  }
  return lines;
}

/**
 * The text to store as a task's Implementation Plan after a run: this run's plan under its own
 * heading, closed by an end marker line. When the text already has a section for the same run,
 * only the text between its heading and its end marker changes. A section written without an end
 * marker ends at the next run section heading or the end of the text. Headings and markers inside
 * fenced code blocks are ignored, and everything outside factory's run sections is kept unchanged.
 */
export function mergeRunPlan(existing: string | null | undefined, runId: number, plan: string): string {
  const current = existing ?? "";
  const heading = runPlanHeading(runId);
  const marker = runPlanEndMarker(runId);
  const section = `${heading}\n\n${plan.trim()}\n\n${marker}`;
  const lines = scanLines(current);
  const headingIndex = lines.findIndex((line) => !line.fenced && line.text === heading);
  if (headingIndex < 0) {
    const kept = current.trimEnd();
    return kept ? `${kept}\n\n${section}` : section;
  }
  const start = lines[headingIndex]!.start;
  for (let i = headingIndex + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.text === marker) return `${current.slice(0, start)}${section}${current.slice(line.end)}`;
    if (!line.fenced && RUN_HEADING.test(line.text)) return `${current.slice(0, start)}${section}\n\n${current.slice(line.start)}`;
  }
  return `${current.slice(0, start)}${section}`;
}

const RUN_HEADING_CAPTURE = /^## Run (\d+) verification plan$/;
const RUN_END_MARKER = /^<!-- factory:end run \d+ plan -->$/;

/** Heading a factory run section gets when a plan prompt shows it as an earlier run's plan. */
export const previousRunPlanHeading = (runId: number): string => `## Previous run ${runId}: plan written by an earlier factory run`;

/**
 * The task's Implementation Plan as a later run's plan prompt shows it: each factory run section's
 * heading says it came from an earlier run and its end marker line is dropped. Text outside factory's
 * run sections and fenced code blocks is kept as it is.
 */
export function labelPreviousRunPlans(plan: string): string {
  return scanLines(plan)
    .flatMap((line) => {
      if (line.fenced) return [line.text];
      const heading = RUN_HEADING_CAPTURE.exec(line.text);
      if (heading) return [previousRunPlanHeading(Number(heading[1]))];
      return RUN_END_MARKER.test(line.text) ? [] : [line.text];
    })
    .join("\n");
}
