import { STATUS_PRESENTATION, STATUS_SEPARATOR, statusDetail, statusText } from "../lib/status.js";
import type { RunStatus } from "../lib/types.js";

/** The run's status as a filled pill: label, then a middle dot (a spinning ring for a working run) and the detail. Renders nothing without a status (a daemon that predates it). */
export function StatusPill(props: { status: RunStatus | undefined; now: number }) {
  const { status, now } = props;
  if (!status) return null;
  const { label, tone } = STATUS_PRESENTATION[status.kind];
  const detail = statusDetail(status, now);
  return (
    <span className={`status-pill status-${tone}`} data-status-kind={status.kind} role="group" aria-label={statusText(status, now)}>
      <span className="status-label">{label}</span>
      {status.kind === "working" ? <span className="status-ring" aria-hidden="true" /> : detail ? <span aria-hidden="true">{STATUS_SEPARATOR.trim()}</span> : null}
      {detail ? <span className="status-detail">{detail}</span> : null}
    </span>
  );
}
