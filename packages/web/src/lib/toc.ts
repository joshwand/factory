/** Prefix of the element ids of the task page sections, the targets of the table of contents links. */
export const TOC_ID_PREFIX = "section-";

export interface TocEntry {
  id: string;
  label: string;
}

/** The element id for the section with this title: lowercase, runs of other characters become one dash. */
export function sectionId(title: string): string {
  return TOC_ID_PREFIX + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export const SECTION_TITLES = {
  subtasks: "Subtasks",
  run: "Run",
  evidence: "Evidence",
  artifact: "Artifact",
  openQuestions: "Open questions",
  steps: "Steps",
  questions: "Questions",
  decisions: "Decisions",
  diff: "Diff",
  taskDetail: "Task detail",
  description: "Description",
  acceptanceCriteria: "Acceptance criteria",
  definitionOfDone: "Definition of done",
  references: "References",
} as const;

export interface TocInput {
  /** Heading of the plan section when the plan is awaiting approval, else null. */
  planHeading: string | null;
  hasOpenQuestions: boolean;
  hasRun: boolean;
  isArtifact: boolean;
  hasSubtasksSection: boolean;
  /** "detail" when the task file was read, "error" when it could not be. */
  detail: "detail" | "error";
  hasReferences: boolean;
  hasClosedQuestions: boolean;
}

/** The table of contents entries, in page order, for the sections the task page renders for this input. */
export function buildToc(input: TocInput): TocEntry[] {
  const titles: string[] = [SECTION_TITLES.run];
  if (input.planHeading !== null) titles.push(input.planHeading);
  if (input.hasOpenQuestions) titles.push(SECTION_TITLES.openQuestions);
  if (input.hasRun) titles.push(input.isArtifact ? SECTION_TITLES.artifact : SECTION_TITLES.evidence);
  if (input.hasSubtasksSection) titles.push(SECTION_TITLES.subtasks);
  if (input.detail === "error") {
    titles.push(SECTION_TITLES.taskDetail);
  } else {
    titles.push(SECTION_TITLES.description, SECTION_TITLES.acceptanceCriteria, SECTION_TITLES.definitionOfDone);
    if (input.hasReferences) titles.push(SECTION_TITLES.references);
  }
  if (input.hasRun) {
    titles.push(SECTION_TITLES.steps);
    if (input.hasClosedQuestions) titles.push(SECTION_TITLES.questions);
    titles.push(SECTION_TITLES.decisions, SECTION_TITLES.diff);
  }
  return titles.map((label) => ({ id: sectionId(label), label }));
}
