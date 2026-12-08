/** What a session of a parent's feature merge run needs to know: the parent task text and its subtasks. */
export interface FeatureMergeContext {
  description: string | null | undefined;
  acceptanceCriteria: readonly string[];
  subtasks: readonly { id: string; title: string }[];
}

/** Lines describing the feature merge: what the run is and the parent task's text and subtasks. */
export function featureMergeLines(taskId: string, ctx: FeatureMergeContext): string[] {
  return [
    `${taskId} is a parent task. Its subtasks were implemented and merged onto its feature branch; this run holds the combined feature, merged with its target branch, and there is no implement step.`,
    ...(ctx.description ? ["", "Parent task description:", ctx.description.trim()] : []),
    ...(ctx.acceptanceCriteria.length ? ["", "Parent task acceptance criteria:", ...ctx.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`)] : []),
    "",
    "Subtasks:",
    ...(ctx.subtasks.length ? ctx.subtasks.map((s) => `- ${s.id}: ${s.title}`) : ["- (none listed)"]),
  ];
}
