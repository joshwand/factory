import { type PrunableRun, type Store, pruneRunWorktrees } from "@factory/core";

export const DEFAULT_PRUNE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const DURATION_UNITS_MS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

export class DurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DurationError";
  }
}

/** Parses durations such as 30m, 12h, 7d, 2w. Throws DurationError for anything else. */
export function parseDuration(text: string): number {
  const match = /^(\d+)([smhdw])$/.exec(text.trim());
  if (!match) throw new DurationError(`invalid duration "${text}" (use e.g. 30m, 12h, 7d, 2w)`);
  return Number(match[1]) * (DURATION_UNITS_MS[match[2] as string] as number);
}

/** Formats a duration in the largest unit that divides it exactly (30m, 12h, 2w), else in ms. */
export function formatDuration(ms: number): string {
  const largestFirst = Object.entries(DURATION_UNITS_MS).sort((a, b) => b[1] - a[1]);
  for (const [unit, size] of largestFirst) if (ms >= size && ms % size === 0) return `${ms / size}${unit}`;
  return `${ms}ms`;
}

export interface PrunedRun extends PrunableRun {
  runId: number;
  projectPath: string;
}

/**
 * Prunes worktrees of aborted or blocked runs. Run rows have no ended-at column, so
 * a run's updated_at stands in for when it ended.
 */
export async function pruneWorktrees(
  store: Store,
  maxAgeMs: number = DEFAULT_PRUNE_MAX_AGE_MS,
  now: Date = new Date(),
): Promise<PrunedRun[]> {
  const pruned: PrunedRun[] = [];
  for (const project of store.listProjects()) {
    const byKey = new Map<string, { runId: number }>();
    const runs: PrunableRun[] = [];
    for (const run of store.listRuns({ projectId: project.id })) {
      if (run.worktreePath === null || run.branch === null) continue;
      byKey.set(run.worktreePath, { runId: run.id });
      runs.push({
        worktreePath: run.worktreePath,
        branch: run.branch,
        state: run.state,
        endedAt: new Date(run.updatedAt),
      });
    }
    const removed = await pruneRunWorktrees({ mainCheckout: project.mainPath, runs, maxAgeMs, now });
    for (const r of removed) {
      pruned.push({ ...r, runId: byKey.get(r.worktreePath)?.runId ?? -1, projectPath: project.mainPath });
    }
  }
  return pruned;
}
