import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, type ResumeBody, type RunAction, type SendBackBody } from "../lib/api.js";
import { renderPlanHtml } from "../lib/planMarkdown.js";
import { APPROVE_PLAN_NOT_AWAITING_CODE, canApprovePlan } from "../lib/runs.js";
import type { CriteriaChanges, PlanDetail, PlanExpectedMethod, PlanScenario, RejectedCriterion, RunResponse } from "../lib/types.js";
import { CANCEL_LABEL } from "./ApproveActions.js";
import { ABORT_LABEL, WORKING_LABEL, actionErrorMessage } from "./BlockedActions.js";
import { PLAN_SENT_BACK_MESSAGE, SendBackBox, postWithBody, reviewActionErrorMessage } from "./ReviewActions.js";

export const PLAN_HEADING = "Spec Review";
export const IMPLEMENTATION_PLAN_HEADING = "Implementation plan";
export const VERIFICATION_PLAN_HEADING = "Verification plan";
export const EXISTING_PLAN_HEADING = "The task's existing plan";
export const SCENARIOS_HEADING = "Scenarios";
export const EXPECTED_METHODS_HEADING = "Expected methods";
export const CRITERIA_CHANGES_HEADING = "Acceptance criteria changes";
export const NO_CRITERIA_CHANGES_MESSAGE = "The plan proposes no changes to the acceptance criteria.";
export const CRITERIA_CHANGES_NOTE = "Applied to the task when you approve this plan.";
export const CRITERIA_REMOVED_LABEL = "removed";
export const CRITERIA_ADDED_LABEL = "added";
export const CRITERIA_AMENDED_LABEL = "amended";
export const CRITERIA_REJECTED_LEAD = "Left out because they do not match the task's criteria (the plan's numbering may assume them):"
export const CONTEXT_HEADING = "Context to load first";
export const MISSING_PATH_LABEL = "missing";
export const REJECTED_PATH_LABEL = "rejected";
export const REJECTED_CONTEXT_LEAD = "Left out of the context (not usable):";
export const NO_CONTEXT_MESSAGE = "The plan lists no context files.";
export const NO_EXISTING_PLAN_MESSAGE = "The task had no implementation plan when this plan was made.";
export const TASK_CHANGED_MESSAGE = "The task changed after this plan was made (title, description, criteria, definition of done, references or implementation plan). Check that the plan still fits before approving.";
export const VERDICT_LABELS: Record<PlanDetail["existingPlan"]["verdict"], string> = {
  none: "No existing plan",
  sufficient: "Existing plan judged sufficient",
  insufficient: "Existing plan judged insufficient",
};
export const PLAN_VERSION_LABEL = (version: number): string => `Version ${version}`;
export const EARLIER_VERSIONS_HEADING = "Earlier versions";
export const SENT_BACK_WITH_LABEL = "Sent back with:";
export const APPROVE_PLAN_LABEL = "Approve specification";
export const CONFIRM_APPROVE_PLAN_LABEL = "Confirm approve specification";
export const APPROVE_PLAN_PROMPT = "Approve this specification? The run then claims the task and starts implementing.";
export const PLAN_APPROVED_MESSAGE = "Plan approved. The run moves on to implement.";
export const PLAN_ABORTED_MESSAGE = "Run aborted. The task stays ready.";
export const NOT_AWAITING_PLAN_MESSAGE = "The run is no longer waiting for plan approval.";

/** The text shown for a failed plan action; branches on the server's error code, never on message text. */
export function planActionErrorMessage(error: unknown): string {
  if (error instanceof ApiError && (error.code === APPROVE_PLAN_NOT_AWAITING_CODE || error.code === "not-blocked")) return NOT_AWAITING_PLAN_MESSAGE;
  return reviewActionErrorMessage(error);
}

export type PostPlanAction = (runId: number, action: RunAction, body?: ResumeBody | SendBackBody) => Promise<RunResponse>;

/**
 * Approve specification (with a Confirm step, as Approve has) and Abort for a run waiting for plan approval.
 * Shows what the server answered: the outcome of the action, or the message for its error code.
 * Renders nothing for a run in any other state, unless an outcome is still on show.
 */
export function PlanActions(props: { runId: number; state: string; post?: PostPlanAction; onDone?: (action: RunAction, response: RunResponse) => void }) {
  const post = props.post ?? postWithBody;
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState<RunAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const open = canApprovePlan({ state: props.state });
  useEffect(() => {
    if (!open) setConfirming(false);
  }, [open]);
  if (!open && outcome === null) return null;

  const run = async (action: RunAction, body?: SendBackBody): Promise<boolean> => {
    if (working !== null) return false;
    setWorking(action);
    setError(null);
    try {
      const response = body === undefined ? await post(props.runId, action) : await post(props.runId, action, body);
      if (mounted.current) {
        setConfirming(false);
        setOutcome(action === "abort" ? PLAN_ABORTED_MESSAGE : action === "send-back" ? PLAN_SENT_BACK_MESSAGE : PLAN_APPROVED_MESSAGE);
      }
      props.onDone?.(action, response);
      return true;
    } catch (err) {
      if (mounted.current) setError(planActionErrorMessage(err));
      return false;
    } finally {
      if (mounted.current) setWorking(null);
    }
  };
  const errorId = `plan-error-${props.runId}`;
  const busy = working !== null;
  return (
    <div className="plan-actions" role="group" aria-label="Plan actions">
      {open ? (
        confirming ? (
          <>
            <p className="approve-prompt">{APPROVE_PLAN_PROMPT}</p>
            <button type="button" disabled={busy} onClick={() => void run("approve-plan")} aria-describedby={error ? errorId : undefined}>
              {working === "approve-plan" ? WORKING_LABEL : CONFIRM_APPROVE_PLAN_LABEL}
            </button>{" "}
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>
              {CANCEL_LABEL}
            </button>{" "}
          </>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => setConfirming(true)}>
              {APPROVE_PLAN_LABEL}
            </button>{" "}
          </>
        )
      ) : null}
      {open ? (
        <>
          <SendBackBox runId={props.runId} disabled={busy} working={working === "send-back"} onSend={(text) => run("send-back", { text })} />{" "}
        </>
      ) : null}
      {open ? (
        <button type="button" disabled={busy} onClick={() => void run("abort")} aria-describedby={error ? errorId : undefined}>
          {working === "abort" ? WORKING_LABEL : ABORT_LABEL}
        </button>
      ) : null}
      {outcome !== null ? (
        <p className="plan-outcome" role="status">
          {outcome}
        </p>
      ) : null}
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The acceptance criteria a plan proposes to remove and add, or a muted line when it proposes none. Text is shown as text. */
function CriteriaChangesView(props: { changes: CriteriaChanges | undefined; rejected: RejectedCriterion[] | undefined }) {
  const changes = props.changes;
  const rejected = props.rejected ?? [];
  const rejectedList =
    rejected.length > 0 ? (
      <>
        <p className="muted">{CRITERIA_REJECTED_LEAD}</p>
        <ul className="plan-criteria plan-criteria-rejected">
          {rejected.map((r, index) => (
            <li key={`${index}:${r.number}`}>
              <span className="chip chip-missing">{r.newText !== undefined ? CRITERIA_AMENDED_LABEL : CRITERIA_REMOVED_LABEL}</span> {r.number}. {r.text}
              {r.newText !== undefined ? ` -> ${r.newText}` : ""}
              <span className="muted"> ({r.reason})</span>
            </li>
          ))}
        </ul>
      </>
    ) : null;
  if (!changes || (changes.remove.length === 0 && (changes.amend ?? []).length === 0 && changes.add.length === 0)) {
    return (
      <>
        <p className="muted">{NO_CRITERIA_CHANGES_MESSAGE}</p>
        {rejectedList}
      </>
    );
  }
  return (
    <>
      <p className="muted">{CRITERIA_CHANGES_NOTE}</p>
      <ul className="plan-criteria">
        {changes.remove.map((r) => (
          <li key={`remove:${r.number}`} className="plan-criteria-removed">
            <span className="chip chip-missing">{CRITERIA_REMOVED_LABEL}</span> <del>{r.number}. {r.text}</del>
          </li>
        ))}
        {(changes.amend ?? []).map((a) => (
          <li key={`amend:${a.number}`} className="plan-criteria-amended">
            <span className="chip chip-run">{CRITERIA_AMENDED_LABEL}</span> <del>{a.number}. {a.text}</del> {a.newText}
          </li>
        ))}
        {changes.add.map((text, index) => (
          <li key={`add:${index}`} className="plan-criteria-added">
            <span className="chip chip-run">{CRITERIA_ADDED_LABEL}</span> {text}
          </li>
        ))}
      </ul>
      {rejectedList}
    </>
  );
}

/** One plan text rendered from markdown to sanitized HTML. */
function PlanText(props: { markdown: string }) {
  const html = useMemo(() => renderPlanHtml(props.markdown), [props.markdown]);
  return <div className="plan-text plan-markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

const METHOD_ITEM_LABEL = { ac: "AC", dod: "DoD" } as const;

/** The scenarios of a verification plan: each one's name, one-line spec and numbered steps. Renders nothing for a plan that has none (one stored before the lists existed). */
function ScenariosView(props: { scenarios: PlanScenario[] | undefined; level: 4 | 5 }) {
  const { scenarios } = props;
  if (!scenarios || scenarios.length === 0) return null;
  const Heading = `h${props.level}` as "h4" | "h5";
  return (
    <>
      <Heading>{SCENARIOS_HEADING}</Heading>
      <ol className="plan-scenarios">
        {scenarios.map((sc) => (
          <li key={sc.name}>
            <strong>{sc.name}</strong>
            <span className="muted"> {sc.spec}</span>
            <ol className="plan-scenario-steps">
              {sc.steps.map((step, index) => (
                <li key={`${index}:${step}`}>{step}</li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </>
  );
}

/** The method the plan expects for each acceptance criterion and definition of done item. Renders nothing for a plan that has none. */
function ExpectedMethodsView(props: { methods: PlanExpectedMethod[] | undefined; level: 4 | 5 }) {
  const { methods } = props;
  if (!methods || methods.length === 0) return null;
  const Heading = `h${props.level}` as "h4" | "h5";
  return (
    <>
      <Heading>{EXPECTED_METHODS_HEADING}</Heading>
      <ul className="plan-methods">
        {methods.map((m, index) => (
          <li key={`${index}:${m.kind}:${m.number}`}>
            {METHOD_ITEM_LABEL[m.kind]} {m.number} <span className="chip chip-run">{m.method}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The plan a run waits to have approved: implementation plan, verification plan, the agent's verdict on the
 * task's existing plan with its reason, and the context list with paths missing from the worktree flagged.
 * Says so when the task changed after the plan was made. The plan texts are markdown: they are rendered and sanitized, and raw HTML in them is shown as text.
 * The other fields are shown as plain text.
 */
export function PlanView(props: { plan: PlanDetail }) {
  const { plan } = props;
  const missing = new Set(plan.missingContext);
  const rejected = plan.rejectedContext ?? [];
  const earlier = (plan.versions ?? []).filter((v) => v.version !== plan.version);
  const latestComment = plan.versions?.find((v) => v.version === plan.version)?.comment ?? null;
  return (
    <div className="plan-view">
      {plan.version !== undefined ? (
        <p className="plan-version">
          <span className="chip chip-run">{PLAN_VERSION_LABEL(plan.version)}</span>
          {latestComment !== null ? (
            <>
              {" "}
              <span className="muted">
                {SENT_BACK_WITH_LABEL} {latestComment}
              </span>
            </>
          ) : null}
        </p>
      ) : null}
      {plan.taskChanged === true ? (
        <p className="admonition admonition-attention" role="status">
          {TASK_CHANGED_MESSAGE}
        </p>
      ) : null}
      {plan.planAnswers?.length ? <section>
        <h4>Questions answered during planning</h4>
        {plan.planAnswers.map((a, i) => <div key={i}>
          <p className="question-text">{a.question}</p>
          <p><strong>Your answer</strong> {a.reply}</p>
        </div>)}
      </section> : null}
      {plan.specSummary ? <PlanText markdown={plan.specSummary} /> : null}
      {(!plan.specSummary || plan.criteriaRejected?.length || plan.criteriaChanges?.add.length ||
        plan.criteriaChanges?.remove.length || plan.criteriaChanges?.amend.length) ? <>
        <h4>{CRITERIA_CHANGES_HEADING}</h4>
        <CriteriaChangesView changes={plan.criteriaChanges} rejected={plan.criteriaRejected} />
      </> : null}
      <details open={!plan.specSummary}>
        <summary>Technical details</summary>
        <h4>{EXISTING_PLAN_HEADING}</h4>
        <p className="plan-verdict">
          <strong>{VERDICT_LABELS[plan.existingPlan.verdict]}.</strong> {plan.existingPlan.verdict === "none" ? NO_EXISTING_PLAN_MESSAGE : plan.existingPlan.reason}
        </p>
        {plan.existingPlan.verdict === "none" ? <p className="muted">{plan.existingPlan.reason}</p> : null}
        <h4>{IMPLEMENTATION_PLAN_HEADING}</h4>
        <PlanText markdown={plan.implementationPlan} />
        <h4>{VERIFICATION_PLAN_HEADING}</h4>
        <PlanText markdown={plan.verificationPlan} />
        <ScenariosView scenarios={plan.scenarios} level={4} />
        <ExpectedMethodsView methods={plan.expectedMethods} level={4} />
        <h4>{CONTEXT_HEADING}</h4>
        {plan.context.length === 0 ? (
          <p className="muted">
            {NO_CONTEXT_MESSAGE}
            {plan.contextEmptyReason ? ` ${plan.contextEmptyReason}` : ""}
          </p>
        ) : (
          <ul className="plan-context">
            {plan.context.map((entry) => (
              <li key={entry.path}>
                <code>{entry.path}</code>
                {missing.has(entry.path) ? <span className="chip chip-missing">{MISSING_PATH_LABEL}</span> : null}
                <span className="muted"> {entry.why}</span>
              </li>
            ))}
          </ul>
        )}
        {rejected.length > 0 ? (
          <>
            <p className="muted">{REJECTED_CONTEXT_LEAD}</p>
            <ul className="plan-context plan-context-rejected">
              {rejected.map((entry, index) => (
                <li key={`${index}:${entry.path}`}>
                  <code>{entry.path}</code>
                  <span className="chip chip-missing">{REJECTED_PATH_LABEL}</span>
                  <span className="muted"> {entry.reason}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </details>
      {earlier.length > 0 ? (
        <>
          <h4>{EARLIER_VERSIONS_HEADING}</h4>
          {earlier.map((v) => (
            <details key={v.version} className="plan-earlier">
              <summary>
                {PLAN_VERSION_LABEL(v.version)}
                {v.comment !== null ? ` (${SENT_BACK_WITH_LABEL} ${v.comment})` : ""}
              </summary>
              {v.planAnswers?.map((a, i) => <p key={i}>{a.question} <strong>Your answer</strong> {a.reply}</p>)}
              {v.specSummary ? <PlanText markdown={v.specSummary} /> : null}
              <h5>{IMPLEMENTATION_PLAN_HEADING}</h5>
              <PlanText markdown={v.implementationPlan} />
              <h5>{VERIFICATION_PLAN_HEADING}</h5>
              <PlanText markdown={v.verificationPlan} />
              <ScenariosView scenarios={v.scenarios} level={5} />
              <ExpectedMethodsView methods={v.expectedMethods} level={5} />
              <h5>{CRITERIA_CHANGES_HEADING}</h5>
              <CriteriaChangesView changes={v.criteriaChanges} rejected={v.criteriaRejected} />
            </details>
          ))}
        </>
      ) : null}
    </div>
  );
}
