import { APPROVE_ERROR_CODE, type MergeStepOutput, RUN_STATE } from "@factory/core";
import { FactorydConnectError, callFactoryd, findFactorydEndpoint, responseErrorMessage } from "./factoryd-client.js";
import { CLI_ACTOR } from "./http/api-routes.js";
import type { InstanceInfo } from "./instance.js";

export const APPROVE_COMMAND_NAME = "approve";
export const APPROVE_NO_WAIT_FLAG = "no-wait";
export const APPROVE_WAIT_TIMEOUT_FLAG = "wait-timeout";
/** Longer than a merge can take: the merge-time tests may run for the per-step budget, and a merge can be rebuilt several times. */
export const DEFAULT_APPROVE_WAIT_TIMEOUT_MS = 2 * 60 * 60 * 1000;
export const DEFAULT_APPROVE_POLL_MS = 1000;
/** How long the CLI keeps polling through connection errors (such as a factoryd restart) before it fails. */
export const APPROVE_CONNECT_RETRY_WINDOW_MS = 60 * 1000;
/** Route action that approves the plan of an awaiting-plan run. */
const APPROVE_PLAN_ACTION = "approve-plan";
const RUN_ID_PATTERN = /^[1-9]\d*$/;
export const APPROVE_USAGE = `usage: factory approve <run-id> [--${APPROVE_NO_WAIT_FLAG}] [--${APPROVE_WAIT_TIMEOUT_FLAG} <duration>]`;

export class ApproveCommandError extends Error {
  constructor(
    message: string,
    /** The error code factoryd answered with, when it answered with one. */
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApproveCommandError";
  }
}

/** What `factory approve` prints once the plan of an awaiting-plan run is approved. */
export const describePlanApproved = (runId: number): string => `approved the plan of run ${runId}; the run moves to implement`;

interface RunDetailBody {
  run: { id: number; state: string; taskId?: string; outcome?: string | null };
  merge?: MergeStepOutput | null;
}

export interface ApproveCommandOptions {
  home: string;
  /** Arguments after the command name: the run id. */
  args: string[];
  /** Return as soon as the run is merging instead of waiting for the outcome. */
  noWait?: boolean;
  waitTimeoutMs?: number;
  pollMs?: number;
  /** How long polling continues through connection errors; defaults to APPROVE_CONNECT_RETRY_WINDOW_MS. */
  connectRetryWindowMs?: number;
  fetchFn?: typeof fetch;
  isLive?: (info: InstanceInfo) => Promise<boolean>;
  /** Sleeps between polls; defaults to setTimeout. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Text lines describing a refused merge: reason, git or test detail, affected files and the test log path. */
export function describeRefusal(runId: number, merge: Extract<MergeStepOutput, { status: "refused" }>): string {
  const lines = [`run ${runId} was not merged: ${merge.reason}`, merge.detail];
  if (merge.files && merge.files.length > 0) lines.push(`files:`, ...merge.files.map((f) => `  ${f}`));
  if (merge.testLog) lines.push(`test log: ${merge.testLog} (in the run's evidence folder)`);
  lines.push(`the run is awaiting you again; approve again to retry against the current target branch`);
  return lines.join("\n");
}

function describeMerged(runId: number, merge: Extract<MergeStepOutput, { status: "merged" }>, outcome: string | null | undefined): string {
  const lines = [`run ${runId} merged into ${merge.targetBranch ?? "the base branch"}: merge commit ${merge.mergeSha}`];
  lines.push(merge.closeSha ? `close commit ${merge.closeSha}` : "no close commit was made");
  if (merge.testsRan) lines.push(`merge-time tests ran${merge.testLog ? ` (log: ${merge.testLog})` : ""}`);
  if (merge.closeOutProblems && merge.closeOutProblems.length > 0) lines.push(`close-out had problems; run outcome: ${outcome ?? "none recorded"}`);
  return lines.join("\n");
}

async function readDetail(response: Response): Promise<RunDetailBody> {
  return (await response.json()) as RunDetailBody;
}

/**
 * `factory approve <run-id> [--no-wait] [--wait-timeout <duration>]`: approves the run through
 * the running factoryd, then waits until it leaves merging. Returns the text to print on a
 * merge (or on --no-wait); throws ApproveCommandError with the text to print on a refusal,
 * timeout or any other failure. While waiting, connection errors are retried for up to
 * `connectRetryWindowMs` so a factoryd restart does not abandon an approved run.
 */
export async function runApproveCommand(options: ApproveCommandOptions): Promise<string> {
  const [runIdText, ...extra] = options.args;
  if (runIdText === undefined || !RUN_ID_PATTERN.test(runIdText) || extra.length > 0) {
    throw new ApproveCommandError(APPROVE_USAGE);
  }
  const runId = Number(runIdText);
  const timeoutMs = options.waitTimeoutMs ?? DEFAULT_APPROVE_WAIT_TIMEOUT_MS;
  const retryWindowMs = options.connectRetryWindowMs ?? APPROVE_CONNECT_RETRY_WINDOW_MS;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const fetchOption = options.fetchFn ? { fetchFn: options.fetchFn } : {};

  const request = async (method: "GET" | "POST", action = "approve"): Promise<RunDetailBody> => {
    const endpoint = await findFactorydEndpoint(options.home, options.isLive);
    const response = await callFactoryd(endpoint, method, `/api/runs/${runId}${method === "POST" ? `/${action}` : ""}`, {
      ...fetchOption,
      ...(method === "POST" ? { body: { actor: CLI_ACTOR } } : {}),
    });
    if (!response.ok) {
      const code = ((await response.clone().json().catch(() => undefined)) as { error?: { code?: string } } | undefined)?.error?.code;
      throw new ApproveCommandError(await responseErrorMessage(response), code);
    }
    return readDetail(response);
  };

  let detail: RunDetailBody;
  try {
    try {
      detail = await request("POST");
    } catch (err) {
      if (!(err instanceof ApproveCommandError) || err.code !== APPROVE_ERROR_CODE.notAwaitingHuman) throw err;
      // The merge approval refused the run's state; a run that waits for its plan to be approved takes the plan approval instead.
      if ((await request("GET")).run.state !== RUN_STATE.awaitingPlan) throw err;
      await request("POST", APPROVE_PLAN_ACTION);
      return describePlanApproved(runId);
    }
  } catch (err) {
    if (err instanceof FactorydConnectError) throw new ApproveCommandError(err.message);
    throw err;
  }
  if (options.noWait) return `approved run ${runId}; it is ${detail.run.state}`;

  const started = now();
  let failingSince: number | undefined;
  while (detail.run.state === RUN_STATE.merging) {
    if (now() - started >= timeoutMs) {
      throw new ApproveCommandError(
        `gave up waiting for run ${runId} to finish merging; it is still ${RUN_STATE.merging} and the merge continues in factoryd`,
      );
    }
    await sleep(options.pollMs ?? DEFAULT_APPROVE_POLL_MS);
    try {
      detail = await request("GET");
      failingSince = undefined;
    } catch (err) {
      if (!(err instanceof FactorydConnectError)) throw err;
      failingSince ??= now();
      if (now() - failingSince >= retryWindowMs) {
        throw new ApproveCommandError(`${err.message}; gave up after ${retryWindowMs / 1000}s of connection errors while run ${runId} was merging`);
      }
    }
  }

  const merge = detail.merge ?? null;
  if (merge?.status === "merged" && detail.run.state !== RUN_STATE.awaitingHuman) return describeMerged(runId, merge, detail.run.outcome);
  if (merge?.status === "refused" && detail.run.state === RUN_STATE.awaitingHuman) {
    throw new ApproveCommandError(describeRefusal(runId, merge));
  }
  throw new ApproveCommandError(`run ${runId} left ${RUN_STATE.merging} in state ${detail.run.state} without a merge result`);
}
