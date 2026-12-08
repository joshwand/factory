import { RUN_STATE } from "@factory/core";
import { FactorydConnectError, callFactoryd, findFactorydEndpoint, responseErrorMessage } from "./factoryd-client.js";
import { CLI_ACTOR, TASK_ID_PATTERN } from "./http/api-routes.js";
import type { InstanceInfo } from "./instance.js";

export const RESUME_COMMAND_NAME = "resume";
export const RESUME_RUN_FLAG = "run";
export const RESUME_PROJECT_FLAG = "project";
export const RESUME_TURNS_FLAG = "turns";
export const RESUME_MINUTES_FLAG = "minutes";
export const RESUME_BUDGET_FLAG = "budget";
export const RESUME_USAGE =
  `usage: factory resume <task-id> [--${RESUME_RUN_FLAG} <run-number>] [--${RESUME_PROJECT_FLAG} <slug>] ` +
  `[--${RESUME_TURNS_FLAG} N] [--${RESUME_MINUTES_FLAG} N] [--${RESUME_BUDGET_FLAG} USD]`;
const POSITIVE_NUMBER_PATTERN = /^\d+(\.\d+)?$/;
const POSITIVE_INTEGER_PATTERN = /^[1-9]\d*$/;

export class ResumeCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeCommandError";
  }
}

interface RunListEntry {
  id: number;
  projectSlug: string;
  taskId: string;
  runNumber: number;
  state: string;
}

interface ResumeResponse {
  run: { id: number; state: string };
  resumes: { id: number; role: string }[];
}

export interface ResumeCommandOptions {
  home: string;
  /** Arguments after the command name: the task id. */
  args: string[];
  /** Run number of the task's run to resume; defaults to the task's only blocked run. */
  runNumber?: string;
  /** Project slug, needed only when several projects have a task with that id. */
  project?: string;
  turns?: string;
  minutes?: string;
  budget?: string;
  fetchFn?: typeof fetch;
  isLive?: (info: InstanceInfo) => Promise<boolean>;
}

function parseFlag(flag: string, text: string | undefined, pattern: RegExp, what: string): number | undefined {
  if (text === undefined) return undefined;
  if (!pattern.test(text) || Number(text) <= 0) throw new ResumeCommandError(`--${flag} must be ${what}, got "${text}"`);
  return Number(text);
}

const describeRuns = (runs: RunListEntry[]): string => runs.map((r) => `run ${r.runNumber} (${r.state})`).join(", ");

/** Picks the run to resume from the runs of one task: the named run number, else the task's only blocked run. */
function pickRun(taskId: string, runs: RunListEntry[], runNumber: number | undefined, project: string | undefined): RunListEntry {
  const ofTask = runs.filter((r) => r.taskId === taskId && (project === undefined || r.projectSlug === project));
  if (ofTask.length === 0) throw new ResumeCommandError(`no run found for ${taskId}${project ? ` in project ${project}` : ""}`);
  const candidates = runNumber === undefined ? ofTask.filter((r) => r.state === RUN_STATE.blocked) : ofTask.filter((r) => r.runNumber === runNumber);
  if (candidates.length === 0) {
    const what = runNumber === undefined ? "no blocked run" : `no run ${runNumber}`;
    throw new ResumeCommandError(`${taskId} has ${what}; its runs: ${describeRuns(ofTask)}`);
  }
  const slugs = [...new Set(candidates.map((r) => r.projectSlug))];
  if (slugs.length > 1) throw new ResumeCommandError(`${taskId} exists in projects ${slugs.join(", ")}; pass --${RESUME_PROJECT_FLAG} <slug>`);
  if (candidates.length > 1) {
    throw new ResumeCommandError(`${taskId} has several blocked runs (${describeRuns(candidates)}); pass --${RESUME_RUN_FLAG} <run-number>`);
  }
  return candidates[0]!;
}

/**
 * `factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]`: resumes
 * the task's blocked run from the step that blocked it, through the running factoryd, and returns the
 * line to print. Throws ResumeCommandError with the message to show on any failure.
 */
export async function runResumeCommand(options: ResumeCommandOptions): Promise<string> {
  const [taskId, ...extra] = options.args;
  if (taskId === undefined || extra.length > 0 || !TASK_ID_PATTERN.test(taskId)) throw new ResumeCommandError(RESUME_USAGE);
  const runNumber = parseFlag(RESUME_RUN_FLAG, options.runNumber, POSITIVE_INTEGER_PATTERN, "a positive whole number");
  const turns = parseFlag(RESUME_TURNS_FLAG, options.turns, POSITIVE_INTEGER_PATTERN, "a positive whole number");
  const minutes = parseFlag(RESUME_MINUTES_FLAG, options.minutes, POSITIVE_NUMBER_PATTERN, "a positive number");
  const budgetUsd = parseFlag(RESUME_BUDGET_FLAG, options.budget, POSITIVE_NUMBER_PATTERN, "a positive number of USD");
  const fetchOption = options.fetchFn ? { fetchFn: options.fetchFn } : {};

  try {
    const endpoint = await findFactorydEndpoint(options.home, options.isLive);
    const listing = await callFactoryd(endpoint, "GET", "/api/runs", fetchOption);
    if (!listing.ok) throw new ResumeCommandError(await responseErrorMessage(listing));
    const { runs } = (await listing.json()) as { runs: RunListEntry[] };
    const target = pickRun(taskId, runs, runNumber, options.project);
    const response = await callFactoryd(endpoint, "POST", `/api/runs/${target.id}/resume`, {
      ...fetchOption,
      body: {
        actor: CLI_ACTOR,
        ...(turns === undefined ? {} : { turns }),
        ...(minutes === undefined ? {} : { minutes }),
        ...(budgetUsd === undefined ? {} : { budgetUsd }),
      },
    });
    if (!response.ok) throw new ResumeCommandError(await responseErrorMessage(response));
    const detail = (await response.json()) as ResumeResponse;
    const limits = [
      turns === undefined ? "" : `${turns} turns`,
      minutes === undefined ? "" : `${minutes} minutes`,
      budgetUsd === undefined ? "" : `+$${budgetUsd} run budget`,
    ].filter(Boolean);
    const step = detail.resumes.at(-1)?.role ?? "blocked";
    return `resumed ${taskId} run ${target.runNumber} (run id ${target.id}) from the ${step} step${
      limits.length > 0 ? ` with ${limits.join(", ")}` : ""
    }; it is now ${detail.run.state}`;
  } catch (err) {
    if (err instanceof FactorydConnectError) throw new ResumeCommandError(err.message);
    throw err;
  }
}
