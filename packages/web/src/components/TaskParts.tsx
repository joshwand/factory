import { useEffect, useRef, useState } from "react";
import { formatCost,formatDuration, formatTime, runElapsedMs } from "../lib/format.js";
import type { Route } from "../lib/route.js";
import type { ChecklistItem, DecisionRecord, QuestionRecord, ResumeRecord, RunResponse, RunSummary, StepRecord, TaskDetail } from "../lib/types.js";
import { FIX_SOURCE_LABELS, isActive, runChipClass, stateLabel } from "../lib/runs.js";
import { Link } from "../lib/useRoute.js";
import { FACTORY_ASSIGNEE } from "../lib/assignee.js";
import { StatusPill } from "./StatusPill.js";
import { ReplyForm, type PostReply } from "./ReplyForm.js";

export const NO_RUNS_MESSAGE = "No runs yet.";
export const NO_DECISIONS_MESSAGE = "No decisions yet.";
export const NO_STEPS_MESSAGE = "No steps yet.";
export const NO_DESCRIPTION_MESSAGE = "No description.";
const FILE_URL_PREFIX = "file://";
const EMPTY_CELL = "-";
const STEP_RUNNING_STATE = "running";
/** The apiKeySource values of a session on the subscription (CLI login or subscription token); any other source is billed elsewhere. */
export const SUBSCRIPTION_AUTH_SOURCES: readonly string[] = ["none", "oauth"];
export const WAITING_FOR_REPLY_MESSAGE = "Waiting for your reply";
export const REPLY_COMMAND_HINT = "Run it, type your answer, then press Ctrl-D.";
const REPLY_COMMAND_STDIN_ARG = "-";
export const REPLY_FALLBACK_LABEL = "Or from a terminal:";
const AWAITING_HUMAN_STATE = "awaiting-human";
export const ADMONITION_ATTENTION_CLASS = "admonition admonition-attention";
export const REPLY_SENT_MESSAGE = "Reply sent.";
export const REPLY_SENDING_MESSAGE = "Sending reply...";
export const QUESTION_TITLE_ONE = "Question from the agent";
export const QUESTION_TITLE_MANY = "Questions from the agent";
/** Run cell text: the run number within the task, then factory's global run id, which `factory reply` takes. */
export const runNumberLabel = (runNumber: number, runId: number): string => `#${runNumber} (factory run ${runId})`;

type TaskRoute = Extract<Route, { page: "task" }>;

/** The URL target for a run of this task; the latest run needs no `run` parameter. */
/** Chip marking a task assigned to @factory; shared by the board card and the task page header. */
export function FactoryChip() {
  return <span className="chip chip-factory" title={`Assigned to ${FACTORY_ASSIGNEE}`}>{FACTORY_ASSIGNEE}</span>;
}

export function runRoute(base: TaskRoute, runId: number | undefined): TaskRoute {
  const { run: _run, artifact: _artifact, statement: _statement, ...rest } = base;
  return runId === undefined ? rest : { ...rest, run: runId };
}

/** Link target for a session transcript file. */
export function transcriptUrl(path: string): string {
  return `${FILE_URL_PREFIX}${path.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * Duration of a step: the recorded figure, else ended minus started, else (for a running step,
 * when the current time is given) now minus started, else null.
 */
export function stepDurationMs(step: StepRecord, now?: number): number | null {
  if (step.durationMs !== null) return step.durationMs;
  if (step.startedAt !== null && step.endedAt !== null) return Math.max(0, step.endedAt - step.startedAt);
  if (now !== undefined && step.state === STEP_RUNNING_STATE && step.startedAt !== null) return Math.max(0, now - step.startedAt);
  return null;
}

/**
 * The run's time on the task page: claim to now while a step is running, else claim to the
 * latest step end (labelled "Run time"). A finished run uses the server's figure; a run
 * whose steps are not known yet has no figure.
 */
export function runTimeFacts(run: RunSummary, steps: StepRecord[] | undefined, now: number): { label: string; ms: number | null } {
  if (steps?.some((s) => s.state === STEP_RUNNING_STATE)) return { label: "Elapsed", ms: Math.max(0, now - run.createdAt) };
  if (!isActive(run.state)) return { label: "Run time", ms: runElapsedMs(run, now) };
  if (steps === undefined) return { label: "Run time", ms: null };
  const lastEnd = steps.reduce<number | null>((latest, s) => (s.endedAt !== null && (latest === null || s.endedAt > latest) ? s.endedAt : latest), null);
  return { label: "Run time", ms: lastEnd === null ? null : Math.max(0, lastEnd - run.createdAt) };
}

/** Facts about the shown run: number, state, outcome, branch, target branch, elapsed time and cost. */
export function RunFacts(props: { run: RunSummary; now: number; steps?: StepRecord[] }) {
  const { run, now, steps } = props;
  const time = runTimeFacts(run, steps, now);
  return (
    <dl className="task-facts">
      <dt>Run</dt>
      <dd>{runNumberLabel(run.runNumber, run.id)}</dd>
      <dt>State</dt>
      <dd>
        {run.status ? <StatusPill status={run.status} now={now} /> : <span className={`chip ${runChipClass(run.state)}`}>{stateLabel(run)}</span>}
      </dd>
      <dt>Outcome</dt>
      <dd>{run.outcome ?? EMPTY_CELL}</dd>
      <dt>Branch</dt>
      <dd>{run.branch ?? EMPTY_CELL}</dd>
      <dt>Target</dt>
      <dd>{run.targetBranch ?? EMPTY_CELL}</dd>
      <dt>{time.label}</dt>
      <dd>{time.ms === null ? EMPTY_CELL : formatDuration(time.ms)}</dd>
      <dt>Cost</dt>
      <dd>{formatCost(run.costUsd)}</dd>
    </dl>
  );
}

/** Every run of the task, newest first; the shown run is marked and the others link to `?run=<id>`. */
export function RunsList(props: { runs: RunSummary[]; shownId: number | undefined; base: TaskRoute }) {
  if (props.runs.length === 0) return <p className="muted">{NO_RUNS_MESSAGE}</p>;
  const ordered = [...props.runs].sort((a, b) => b.runNumber - a.runNumber);
  return (
    <table className="runs task-runs">
      <thead>
        <tr>
          <th>Run</th>
          <th>State</th>
          <th>Outcome</th>
          <th className="num">Cost</th>
          <th>Started</th>
        </tr>
      </thead>
      <tbody>
        {ordered.map((run) => {
          const current = run.id === props.shownId;
          return (
            <tr key={run.id} className={current ? "run-current" : undefined} aria-current={current ? "true" : undefined}>
              <td>
                <Link to={runRoute(props.base, run.id)}>Run {run.runNumber}</Link>
                {current ? <span className="chip chip-run">current</span> : null}
              </td>
              <td>{stateLabel(run)}</td>
              <td>{run.outcome ?? EMPTY_CELL}</td>
              <td className="num">{formatCost(run.costUsd)}</td>
              <td>{formatTime(run.createdAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Checklist(props: { title: string; items: ChecklistItem[] }) {
  return (
    <section className="task-section">
      <h3>{props.title}</h3>
      {props.items.length === 0 ? (
        <p className="muted">None.</p>
      ) : (
        <ul className="checklist">
          {props.items.map((item, i) => (
            <li key={item.index ?? i}>
              <input type="checkbox" checked={item.checked === true} disabled readOnly aria-label={item.text} />
              <span className="checklist-number">{`#${item.index ?? i + 1}`}</span> {item.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Description, acceptance criteria, definition of done and references; the error text replaces them when the detail could not be read. */
export function TaskDetailSections(props: { detail: TaskDetail | null; detailError: string | null }) {
  const { detail, detailError } = props;
  if (detail === null) {
    return (
      <section className="task-section">
        <h3>Task detail</h3>
        <p className="error">Task detail is unavailable: {detailError ?? "unknown reason"}</p>
      </section>
    );
  }
  return (
    <>
      <section className="task-section">
        <h3>Description</h3>
        {detail.description ? <p className="task-description">{detail.description}</p> : <p className="muted">{NO_DESCRIPTION_MESSAGE}</p>}
      </section>
      <Checklist title="Acceptance criteria" items={detail.acceptanceCriteria} />
      <Checklist title="Definition of done" items={detail.definitionOfDone} />
      {detail.references.length > 0 ? (
        <section className="task-section">
          <h3>References</h3>
          <ul>
            {detail.references.map((reference) => (
              <li key={reference}>{reference}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** The warning text for a step whose session did not use the subscription login, or null when there is nothing to warn about. */
export function authWarning(step: StepRecord): string | null {
  const source = step.authSource ?? null;
  if (source === null || SUBSCRIPTION_AUTH_SOURCES.includes(source)) return null;
  return `Not the subscription login (credential source: ${source})`;
}

function SessionCell(props: { step: StepRecord; onCopy: (path: string) => void }) {
  const { step } = props;
  if (step.sessionId === null) return <span className="muted">{EMPTY_CELL}</span>;
  return (
    <>
      <code className="session-id">{step.sessionId}</code>
      {step.transcriptPath !== null ? (
        <>
          {" "}
          <a href={transcriptUrl(step.transcriptPath)}>transcript</a>{" "}
          <button type="button" className="copy-path" onClick={() => props.onCopy(step.transcriptPath ?? "")}>
            Copy path
          </button>
        </>
      ) : null}
    </>
  );
}

/** Copies text with the clipboard API; ignores a browser that refuses. */
export function copyToClipboard(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
}

/** The limits a resume gave, such as "200 turns, 90 minutes, +$3 run budget"; empty when it gave none. */
export function resumeLimitsText(resume: ResumeRecord): string {
  return [
    resume.turns === null ? "" : `${resume.turns} turns`,
    resume.minutes === null ? "" : `${resume.minutes} minutes`,
    resume.budgetUsd === null ? "" : `+${formatCost(resume.budgetUsd)} run budget`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The step table cell for a step a resume started: who resumed it and the limits they gave. */
export function resumeCellText(resume: ResumeRecord): string {
  const limits = resumeLimitsText(resume);
  return `resumed by ${resume.actor}${limits ? `: ${limits}` : ""}`;
}

/** What the latest resume of the run did and where the run is now; renders nothing for a run that was never resumed. The state updates with the run's live data. */
export function ResumeNotice(props: { resumes: ResumeRecord[] | undefined; state: string }) {
  const latest = props.resumes?.at(-1);
  if (latest === undefined) return null;
  const limits = resumeLimitsText(latest);
  return (
    <p className="resume-notice" role="status">
      {`Resumed by ${latest.actor} from the ${latest.role} step${limits ? ` with ${limits}` : ""}. The run is now ${props.state}.`}
    </p>
  );
}

/** The run's steps as a table. */
export function StepTimeline(props: { steps: StepRecord[]; now?: number; onCopy?: (path: string) => void }) {
  if (props.steps.length === 0) return <p className="muted">{NO_STEPS_MESSAGE}</p>;
  const onCopy = props.onCopy ?? copyToClipboard;
  return (
    <table className="runs step-timeline">
      <thead>
        <tr>
          <th className="num">#</th>
          <th>Role</th>
          <th>State</th>
          <th>Model</th>
          <th>Session</th>
          <th>Started</th>
          <th className="num">Duration</th>
          <th className="num">Turns</th>
          <th className="num">Cost</th>
          <th>Exit</th>
          <th>Resume</th>
        </tr>
      </thead>
      <tbody>
        {props.steps.map((step) => {
          const duration = stepDurationMs(step, props.now);
          const warning = authWarning(step);
          return (
            <tr key={step.id}>
              <td className="num">{step.ordinal}</td>
              <td>
                {step.fixSource ? `${step.role} (${FIX_SOURCE_LABELS[step.fixSource] ?? step.fixSource})` : step.role}
                {warning !== null ? (
                  <div className="step-auth-warning" role="status">
                    {warning}
                  </div>
                ) : null}
              </td>
              <td>
                {step.state}
                {step.state === STEP_RUNNING_STATE && duration !== null ? (
                  <span className="step-spinner-chip" title="Running now">
                    <span className="status-ring" aria-hidden="true" />
                    {formatDuration(duration)}
                  </span>
                ) : null}
              </td>
              <td>{step.model ?? EMPTY_CELL}</td>
              <td>
                <SessionCell step={step} onCopy={onCopy} />
              </td>
              <td>{step.startedAt === null ? EMPTY_CELL : formatTime(step.startedAt)}</td>
              <td className="num">{duration === null ? EMPTY_CELL : formatDuration(duration)}</td>
              <td className="num">{step.turns ?? EMPTY_CELL}</td>
              <td className="num">{step.costUsd === null ? EMPTY_CELL : formatCost(step.costUsd)}</td>
              <td>{step.error ?? step.exitSubtype ?? EMPTY_CELL}</td>
              <td className="step-resume">{step.resume ? resumeCellText(step.resume) : EMPTY_CELL}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What each decision kind is called on the page; a kind not listed shows as it is. */
export const DECISION_LABELS: Readonly<Record<string, string>> = {
  approve: "Approved",
  "approve-plan": "Plan approved",
  send_back: "Sent back",
  abort: "Aborted",
};

/** Human decisions on the run: kind, comment and time. */
export function DecisionHistory(props: { decisions: DecisionRecord[] }) {
  if (props.decisions.length === 0) return <p className="muted">{NO_DECISIONS_MESSAGE}</p>;
  return (
    <ul className="decision-list">
      {props.decisions.map((d) => (
        <li key={d.id}>
          <span className="chip chip-run">{DECISION_LABELS[d.kind] ?? d.kind}</span> <span className="muted">{formatTime(d.at)}</span>
          {d.waitedMs !== undefined && d.waitedMs !== null ? <span className="muted"> after waiting {formatDuration(d.waitedMs)}</span> : null}
          {d.comment ? <p className="decision-comment">{d.comment}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/** The shell command that answers a waiting run; it reads the answer from stdin so the shell never expands it. */
export function replyCommand(runId: number): string {
  return `factory reply ${runId} ${REPLY_COMMAND_STDIN_ARG}`;
}

/** One question with its asked time and its reply, or a note that it was never answered. */
function QuestionItem(props: { question: QuestionRecord; runState: string }) {
  const q = props.question;
  return (
    <li>
      <p className="question-text">{q.question}</p>
      <span className="muted">Asked {formatTime(q.askedAt)}</span>
      {q.reply !== null ? (
        <>
          <p className="question-reply">{q.reply}</p>
          <span className="muted">Replied {q.repliedAt === null ? EMPTY_CELL : formatTime(q.repliedAt)}</span>
        </>
      ) : q.open ? (
        <p className="question-waiting">
          <strong>{WAITING_FOR_REPLY_MESSAGE}</strong>
        </p>
      ) : (
        <p className="muted">{`Not answered (run ${props.runState})`}</p>
      )}
    </li>
  );
}

/**
 * Questions that are no longer open (answered, or never answered because the run moved on),
 * oldest first, as plain history with no admonition. Renders nothing when there are none.
 */
export function QuestionHistory(props: { runState: string; questions: QuestionRecord[] }) {
  const closed = props.questions.filter((q) => !q.open);
  if (closed.length === 0) return null;
  return (
    <ul className="question-list">
      {closed.map((q) => (
        <QuestionItem key={q.id} question={q} runState={props.runState} />
      ))}
    </ul>
  );
}

type ReplyProgress = "idle" | "sending" | "sent";

/** True when nothing holds focus, as after the element that had it was removed. */
function focusIsLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/**
 * The questions the run's agent asked that still wait for the operator, in an attention box
 * with the reply form and, as a fallback, the reply command with a Copy button and a hint.
 * Questions that are no longer open are left to `QuestionHistory`.
 *
 * Reply progress is a status line above the box, outside it, so a follow-up question in the box
 * never looks answered. It reads "Sending reply..." from the start of a send until the server
 * answers (shown only when the form is gone, since the form shows its own sending state) and
 * "Reply sent." afterwards, so there is no moment with neither form nor status. A question that
 * opens after the first render takes focus when focus was lost or sat on the status line.
 * Renders nothing when no question is open and no reply was sent or is being sent.
 */
export function QuestionList(props: {
  runId: number;
  runState: string;
  questions: QuestionRecord[];
  onCopy?: (text: string) => void;
  post?: PostReply;
  onReplied?: (run: RunResponse) => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState<ReplyProgress>("idle");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const open = props.questions.filter((q) => q.open);
  const seenOpenIds = useRef<Set<number> | null>(null);
  if (seenOpenIds.current === null) seenOpenIds.current = new Set(open.map((q) => q.id));
  const openIdsKey = open.map((q) => q.id).join(",");
  useEffect(() => {
    const seen = seenOpenIds.current;
    if (seen === null) return;
    const arrived = open.some((q) => !seen.has(q.id));
    for (const q of open) seen.add(q.id);
    if (arrived && (focusIsLost() || document.activeElement === statusRef.current)) titleRef.current?.focus();
    // `open` is derived from props; its ids say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openIdsKey]);
  useEffect(() => {
    if (progress === "sent") (titleRef.current ?? statusRef.current)?.focus();
  }, [progress]);
  const boxGone = open.length === 0;
  useEffect(() => {
    if (boxGone && progress === "sent" && focusIsLost()) statusRef.current?.focus();
  }, [boxGone, progress]);
  const statusText = progress === "sent" ? REPLY_SENT_MESSAGE : progress === "sending" && open.length === 0 ? REPLY_SENDING_MESSAGE : "";
  if (open.length === 0 && progress === "idle") return null;
  const status = (
    <div className="reply-status" role="status" aria-live="polite" tabIndex={-1} ref={statusRef}>
      {statusText}
    </div>
  );
  if (open.length === 0) return status;
  const onCopy = props.onCopy ?? copyToClipboard;
  const command = replyCommand(props.runId);
  const replyable = props.runState === AWAITING_HUMAN_STATE && open.some((q) => q.reply === null);
  const titleId = `question-title-${props.runId}`;
  const onReplied = (run: RunResponse): void => {
    if (!mounted.current) return;
    setProgress("sent");
    props.onReplied?.(run);
  };
  const onSending = (sending: boolean): void => {
    if (!mounted.current) return;
    setProgress((previous) => (sending ? "sending" : previous === "sending" ? "idle" : previous));
  };
  return (
    <>
      {status}
      <div className={ADMONITION_ATTENTION_CLASS} role="region" aria-labelledby={titleId}>
        <h3 className="admonition-title" id={titleId} ref={titleRef} tabIndex={-1}>
          {open.length === 1 ? QUESTION_TITLE_ONE : QUESTION_TITLE_MANY}
        </h3>
        <ul className="question-list">
          {open.map((q) => (
            <QuestionItem key={q.id} question={q} runState={props.runState} />
          ))}
        </ul>
        {replyable ? (
          <>
            <ReplyForm runId={props.runId} post={props.post} onReplied={onReplied} onSending={onSending} />
            <p className="reply-fallback muted">
              {REPLY_FALLBACK_LABEL} <code className="reply-command">{command}</code>{" "}
              <button type="button" className="copy-path" onClick={() => onCopy(command)}>
                Copy
              </button>{" "}
              <span>{REPLY_COMMAND_HINT}</span>
            </p>
          </>
        ) : null}
      </div>
    </>
  );
}
