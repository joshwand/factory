/** A backlog write, described as data so it can be held and replayed later. */
export type WriteOp =
  | { kind: "set-status"; taskId: string; status: string }
  | { kind: "set-assignees"; taskId: string; assignees: readonly string[] }
  | { kind: "add-comment"; taskId: string; text: string; author: string }
  | { kind: "set-plan"; taskId: string; text: string }
  /** Merges one run's verification plan into the task's current plan when the write is applied. */
  | { kind: "merge-plan"; taskId: string; runId: number; text: string }
  | { kind: "append-notes"; taskId: string; text: string }
  | { kind: "set-final-summary"; taskId: string; text: string }
  /** Checks acceptance criteria and Definition of Done items by their 1-based numbers. */
  | { kind: "check-items"; taskId: string; ac: readonly number[]; dod: readonly number[] }
  /**
   * Removes, rewords in place and adds acceptance criteria, then commits the task file on the base branch, when the write
   * is applied. A removal or amendment is skipped when the criterion with that number no longer has that text and an
   * addition is skipped when a criterion with that text exists, so a replay does not duplicate or change another item.
   */
  | {
      kind: "edit-criteria";
      taskId: string;
      remove: readonly { number: number; text: string }[];
      amend: readonly { number: number; text: string; newText: string }[];
      add: readonly string[];
    }
  /**
   * Removes and adds Definition of Done items of the task itself, then commits the task file on the base branch, when the
   * write is applied. A removal is skipped when the item with that number no longer has that text and an addition is skipped
   * when an item with that text exists, so a replay does not duplicate or change another item. Backlog has no way to reword
   * an item in place, so there is no amend.
   */
  | { kind: "edit-dod"; taskId: string; remove: readonly { number: number; text: string }[]; add: readonly string[] }
  /** Adds and removes individual labels; labels not named are left alone. */
  | { kind: "set-labels"; taskId: string; add: readonly string[]; remove: readonly string[] }
  /**
   * Assigns the assignee and sets the ready status when the write is applied, after re-reading the task: it is skipped
   * when the task now has another assignee or is in one of `leaveAloneStatuses`, so a held replay never overwrites a later edit.
   */
  | { kind: "queue-subtask"; taskId: string; assignee: string; readyStatus: string; leaveAloneStatuses: readonly string[] };

export interface QueuedWrite {
  /** Unique, increasing in enqueue order. */
  id: number;
  op: WriteOp;
  enqueuedAt: string;
}

/** Holds writes that could not run because the main checkout was off its base branch. */
export interface WriteQueue {
  enqueue(op: WriteOp): Promise<QueuedWrite>;
  /** Unflushed writes in enqueue order. */
  list(): Promise<QueuedWrite[]>;
  markFlushed(id: number): Promise<void>;
}

export class InMemoryWriteQueue implements WriteQueue {
  private readonly held: QueuedWrite[] = [];
  private nextId = 1;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async enqueue(op: WriteOp): Promise<QueuedWrite> {
    const entry: QueuedWrite = { id: this.nextId++, op, enqueuedAt: this.now().toISOString() };
    this.held.push(entry);
    return entry;
  }

  async list(): Promise<QueuedWrite[]> {
    return [...this.held];
  }

  async markFlushed(id: number): Promise<void> {
    const index = this.held.findIndex((entry) => entry.id === id);
    if (index >= 0) this.held.splice(index, 1);
  }
}

export interface FlushResult {
  flushed: number;
  remaining: number;
  /** Set when a replay failed; the failed write and everything after it stay queued. */
  error?: unknown;
}

/** Replays held writes in order, marking each flushed; stops at the first failure. */
export async function flushWriteQueue(
  queue: WriteQueue,
  apply: (op: WriteOp) => Promise<void>,
): Promise<FlushResult> {
  const pending = await queue.list();
  let flushed = 0;
  for (const entry of pending) {
    try {
      await apply(entry.op);
    } catch (error) {
      return { flushed, remaining: pending.length - flushed, error };
    }
    await queue.markFlushed(entry.id);
    flushed++;
  }
  return { flushed, remaining: 0 };
}
