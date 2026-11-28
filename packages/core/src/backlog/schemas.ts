import { z } from "zod";

/** Fields every task representation carries. Extra fields are kept and ignored. */
const taskSummaryShape = {
  id: z.string(),
  title: z.string(),
  status: z.string(),
  assignees: z.array(z.string()).default([]),
  labels: z.array(z.string()).default([]),
  dependencies: z.array(z.string()).default([]),
  priority: z.string().nullish(),
  type: z.string().nullish(),
  milestone: z.string().nullish(),
  parentTaskId: z.string().nullish(),
  ordinal: z.number().nullish(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
  isReady: z.boolean().optional(),
};

export const taskSummarySchema = z.looseObject(taskSummaryShape);
export type TaskSummary = z.infer<typeof taskSummarySchema>;

export const taskCommentSchema = z.looseObject({
  index: z.number().optional(),
  body: z.string(),
  author: z.string().nullish(),
  createdAt: z.string().nullish(),
});
export type TaskComment = z.infer<typeof taskCommentSchema>;

/** A checklist item as `task view --json` reports acceptance criteria and the definition of done. */
export const taskChecklistItemSchema = z.looseObject({
  index: z.number().optional(),
  text: z.string(),
  checked: z.boolean().optional(),
});
export type TaskChecklistItem = z.infer<typeof taskChecklistItemSchema>;

export const taskDetailSchema = z.looseObject({
  ...taskSummaryShape,
  acceptanceCriteria: z.array(taskChecklistItemSchema).default([]),
  definitionOfDone: z.array(taskChecklistItemSchema).default([]),
  references: z.array(z.string()).default([]),
  path: z.string().nullish(),
  description: z.string().nullish(),
  implementationPlan: z.string().nullish(),
  implementationNotes: z.string().nullish(),
  finalSummary: z.string().nullish(),
  comments: z.array(taskCommentSchema).default([]),
});
export type TaskDetail = z.infer<typeof taskDetailSchema>;

export const taskListEnvelopeSchema = z.looseObject({
  schemaVersion: z.literal(1),
  kind: z.literal("task-list"),
  tasks: z.array(taskSummarySchema),
});

export const taskViewEnvelopeSchema = z.looseObject({
  schemaVersion: z.literal(1),
  kind: z.literal("task-view"),
  task: taskDetailSchema,
});
