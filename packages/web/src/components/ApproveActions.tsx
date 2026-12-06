import { useEffect, useRef, useState } from "react";
import { ApiError, postRunAction } from "../lib/api.js";
import {
  APPROVE_NOT_AWAITING_HUMAN_CODE,
  APPROVE_OPEN_QUESTION_CODE,
  AWAITING_HUMAN_STATE,
  DONE_STATE,
  MERGE_STEP_ROLE,
  MERGING_STATE,
  STEP_DONE_STATE,
  canApprove,
} from "../lib/runs.js";
import { PathLink } from "../lib/useRoute.js";
import type { MergeOutput, MergeRefusalReason, RunResponse, StepRecord } from "../lib/types.js";
import { WORKING_LABEL, actionErrorMessage } from "./BlockedActions.js";

export const APPROVE_LABEL = "Approve";
export const CONFIRM_APPROVE_LABEL = "Confirm approve";
export const CANCEL_LABEL = "Cancel";
export const CONFIRM_PROMPT = "Merge this run into its target branch and close the task?";
export const MERGING_MESSAGE = "Merging into the target branch...";
export const MERGE_WAITING_MESSAGE = "Waiting for the run the engine is working on to finish before merging.";
export const NOT_AWAITING_MESSAGE = "The run is no longer awaiting your approval.";
export const OPEN_QUESTION_MESSAGE = "The run has an open question; answer it before approving.";
export const MERGED_HEADING = "Merged";
export const REFUSED_HEADING = "Not merged";
export const TEST_LOG_LABEL = "Test log";

/** What each refusal reason means for the human. */
export const REFUSAL_REASON_LABELS: Record<MergeRefusalReason, string> = {
  conflict: "The merge conflicts with the target branch",
  "tests-failed": "The tests failed on the merged result",
  "main-not-on-base": "The main checkout is not on the base branch",
  "local-changes": "Local edits in the main checkout conflict with the merge",
  "uncommitted-changes": "The run worktree has uncommitted changes to tracked files",
  "target-checked-out": "The feature branch is checked out in a worktree",
  "merge-failed": "The merge hit an error before it could finish",
};

export type PostApprove = (runId: number, action: "approve") => Promise<RunResponse>;

/** The text shown for a failed approve; branches on the server's error code. */
export function approveErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === APPROVE_NOT_AWAITING_HUMAN_CODE) return NOT_AWAITING_MESSAGE;
    if (error.code === APPROVE_OPEN_QUESTION_CODE) return OPEN_QUESTION_MESSAGE;
  }
  return actionErrorMessage(error);
}

/**
 * The Approve button of an awaiting-human run with no open question. The first click shows a
 * confirmation (Confirm approve, Cancel); only the confirm sends the request. Renders nothing
 * for a run in any other state. `onDone` receives the server's response once it accepts.
 */
export function ApproveAction(props: {
  runId: number;
  state: string;
  openQuestion?: boolean;
  post?: PostApprove;
  onDone?: (response: RunResponse) => void;
}) {
  const post = props.post ?? postRunAction;
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const open = canApprove({ state: props.state, openQuestion: props.openQuestion === true });
  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);
  if (!open) return null;

  const confirm = async (): Promise<void> => {
    if (working) return;
    setWorking(true);
    setError(null);
    try {
      const response = await post(props.runId, "approve");
      if (mounted.current) setConfirming(false);
      props.onDone?.(response);
    } catch (err) {
      if (mounted.current) setError(approveErrorMessage(err));
    } finally {
      if (mounted.current) setWorking(false);
    }
  };
  const errorId = `approve-error-${props.runId}`;
  return (
    <div className="approve-actions" role="group" aria-label="Approve run">
      {confirming ? (
        <>
          <p className="approve-prompt">{CONFIRM_PROMPT}</p>
          <button type="button" disabled={working} onClick={() => void confirm()} aria-describedby={error ? errorId : undefined}>
            {working ? WORKING_LABEL : CONFIRM_APPROVE_LABEL}
          </button>{" "}
          <button type="button" disabled={working} onClick={() => setConfirming(false)}>
            {CANCEL_LABEL}
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setConfirming(true)}>
          {APPROVE_LABEL}
        </button>
      )}
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The live merge status of a run: a merging note while the engine merges, the refusal (reason,
 * detail, conflicted files, test log link) while the run awaits the human after a refused merge,
 * and the merge and close commits once the run is done. Renders nothing otherwise.
 * A merge result shows only while the merge step is the run's latest step, so a later round does not
 * show an earlier attempt's result. A merging run whose merge step has not started yet says it is
 * waiting for the engine's current run. `steps` is undefined until the run detail has loaded.
 * `testLogHref` turns a path in the run's evidence folder into a link to the evidence viewer.
 */
export function MergeStatus(props: {
  state: string;
  merge: MergeOutput | null | undefined;
  steps: readonly Pick<StepRecord, "role" | "state">[] | undefined;
  testLogHref: (path: string) => string;
}) {
  const { state, merge, steps } = props;
  const latest = steps?.at(-1);
  const mergeIsLatest = latest?.role === MERGE_STEP_ROLE;
  if (state === MERGING_STATE) {
    const started = steps === undefined || (mergeIsLatest && latest.state !== STEP_DONE_STATE);
    return (
      <p className="merge-status" role="status">
        {started ? MERGING_MESSAGE : MERGE_WAITING_MESSAGE}
      </p>
    );
  }
  if (!mergeIsLatest) return null;
  if (merge?.status === "refused" && state === AWAITING_HUMAN_STATE) {
    return (
      <div className="merge-status merge-refused" role="status">
        <p>
          <strong>{REFUSED_HEADING}:</strong> {REFUSAL_REASON_LABELS[merge.reason]}.
        </p>
        <pre className="merge-detail">{merge.detail}</pre>
        {merge.files && merge.files.length > 0 ? (
          <ul className="merge-files">
            {merge.files.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
        ) : null}
        {merge.testLog ? (
          <p>
            <PathLink href={props.testLogHref(merge.testLog)}>{TEST_LOG_LABEL}</PathLink>
          </p>
        ) : null}
      </div>
    );
  }
  if (merge?.status === "merged" && state === DONE_STATE) {
    return (
      <div className="merge-status merge-done" role="status">
        <p>
          <strong>{MERGED_HEADING}:</strong> merge commit <code>{merge.mergeSha}</code>
          {merge.closeSha ? (
            <>
              , close commit <code>{merge.closeSha}</code>
            </>
          ) : null}
        </p>
        {merge.testLog ? (
          <p>
            <PathLink href={props.testLogHref(merge.testLog)}>{TEST_LOG_LABEL}</PathLink>
          </p>
        ) : null}
      </div>
    );
  }
  return null;
}
