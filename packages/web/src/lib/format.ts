import { isActive } from "./runs.js";
import type { RunSummary } from "./types.js";

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const COST_DECIMALS = 2;

/** Formats a duration as `1h 02m 05s`, `3m 07s` or `12s`. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / MS_PER_SECOND));
  const seconds = total % SECONDS_PER_MINUTE;
  const minutes = Math.floor(total / SECONDS_PER_MINUTE) % MINUTES_PER_HOUR;
  const hours = Math.floor(total / (SECONDS_PER_MINUTE * MINUTES_PER_HOUR));
  const pad = (n: number): string => String(n).padStart(2, "0");
  if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
  if (minutes > 0) return `${minutes}m ${pad(seconds)}s`;
  return `${seconds}s`;
}

export function formatCost(usd: number): string {
  return `$${usd.toFixed(COST_DECIMALS)}`;
}

/** A timestamp in the viewer's locale, date and time. */
export function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleString();
}

/** Elapsed time of a run: live for active runs (from `now`), the server's figure once finished. */
export function runElapsedMs(run: RunSummary, now: number): number {
  return isActive(run.state) ? Math.max(0, now - run.createdAt) : run.elapsedMs;
}
