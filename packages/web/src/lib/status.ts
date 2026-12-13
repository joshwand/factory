import { formatDuration, formatTime } from "./format.js";
import type { RunStatus, RunStatusKind } from "./types.js";

/** Separator between the parts of a pill's detail text and between its label and detail. */
export const STATUS_SEPARATOR = " · ";

/** Colour of a status pill; each value is the CSS class suffix after `status-`. */
export type StatusTone = "teal" | "orange" | "red" | "green" | "grey";

/** The words and colour shown for each status kind. A kind missing here fails the type check and the table test. */
export const STATUS_PRESENTATION: Readonly<Record<RunStatusKind, { label: string; tone: StatusTone }>> = {
  queued: { label: "Queued", tone: "grey" },
  working: { label: "Working", tone: "teal" },
  "awaiting-plan": { label: "Plan ready for you", tone: "orange" },
  question: { label: "Question for you", tone: "orange" },
  "merge-refused": { label: "Merge refused", tone: "orange" },
  "review-blocks": { label: "Review blocks, your call", tone: "orange" },
  ready: { label: "Ready for your review", tone: "orange" },
  blocked: { label: "Blocked", tone: "red" },
  aborted: { label: "Aborted", tone: "grey" },
  merged: { label: "Merged", tone: "green" },
};

const waiting = (since: number, now: number): string => `waiting ${formatDuration(now - since)}`;
const present = (parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(STATUS_SEPARATOR);

type Of<K extends RunStatusKind> = Extract<RunStatus, { kind: K }>;
type DetailTable = { [K in RunStatusKind]: (status: Of<K>, now: number) => string };

/** The detail text after the label, for each status kind. */
const STATUS_DETAIL: DetailTable = {
  queued: () => "",
  working: (s, now) => present([s.role === null ? null : s.step === null ? s.role : `${s.role} #${s.step}`, s.startedAt === null ? null : formatDuration(now - s.startedAt)]),
  "awaiting-plan": (s, now) => waiting(s.since, now),
  question: (s, now) => present([s.role, waiting(s.askedAt, now)]),
  "merge-refused": (s, now) => present([s.reason, waiting(s.since, now)]),
  "review-blocks": (s, now) => waiting(s.since, now),
  ready: (s, now) => waiting(s.since, now),
  blocked: (s) => s.step ?? "",
  aborted: (s) => present([s.actor, s.fromState === null ? null : `from ${s.fromState}`]),
  merged: (s) => formatTime(s.mergedAt),
};

/** The detail text of a status at time `now`; empty when the kind has none. */
export function statusDetail(status: RunStatus, now: number): string {
  return (STATUS_DETAIL[status.kind] as (s: RunStatus, now: number) => string)(status, now);
}

/** Label and detail together, as read aloud and used for the pill's accessible name. */
export function statusText(status: RunStatus, now: number): string {
  return present([STATUS_PRESENTATION[status.kind].label, statusDetail(status, now)]);
}

/** Where a queued run stands in the queue, such as "#2 in queue"; empty when the position is unknown. */
export function queuePositionText(position: number | null | undefined): string {
  return typeof position === "number" ? `#${position} in queue` : "";
}

/** Status kinds whose detail does not change with the time of day, so nothing needs to tick for them. */
const STATIC_DETAIL_KINDS: readonly RunStatusKind[] = ["queued", "blocked", "aborted", "merged"];

/** True when the status detail shows a time that grows (elapsed or waiting), so the view must refresh its clock. */
export const statusTicks = (status: RunStatus | undefined): boolean => status !== undefined && !STATIC_DETAIL_KINDS.includes(status.kind);
