import { FactorydConnectError, callFactoryd, findFactorydEndpoint, responseErrorMessage } from "./factoryd-client.js";
import type { InstanceInfo } from "./instance.js";
import { STDIN_MARKER } from "./reply.js";

export const RESOLVE_CONFLICTS_COMMAND_NAME = "resolve-conflicts";
/** The actor the CLI names in its request. */
export const RESOLVE_CONFLICTS_ACTOR = "cli";
const RUN_ID_PATTERN = /^[1-9]\d*$/;
export const RESOLVE_CONFLICTS_USAGE = "usage: factory resolve-conflicts <run-id> [comment...]  (or `-` as the comment to read stdin)";

export class ResolveConflictsCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResolveConflictsCommandError";
  }
}

export interface ResolveConflictsCommandOptions {
  home: string;
  /** Arguments after the command name: the run id, then the optional comment words (or `-`). */
  args: string[];
  readStdin?: () => Promise<string>;
  fetchFn?: typeof fetch;
  isLive?: (info: InstanceInfo) => Promise<boolean>;
}

async function readProcessStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * `factory resolve-conflicts <run-id> [comment...]`: asks the running factoryd to start a fix round for the
 * conflict a refused merge hit. Returns the confirmation line; throws ResolveConflictsCommandError with the
 * message to show on any failure.
 */
export async function runResolveConflictsCommand(options: ResolveConflictsCommandOptions): Promise<string> {
  const [runId, ...words] = options.args;
  if (runId === undefined || !RUN_ID_PATTERN.test(runId)) throw new ResolveConflictsCommandError(RESOLVE_CONFLICTS_USAGE);
  const text = words.length === 1 && words[0] === STDIN_MARKER ? await (options.readStdin ?? readProcessStdin)() : words.join(" ");
  const trimmed = text.trim();

  let response: Response;
  try {
    const endpoint = await findFactorydEndpoint(options.home, options.isLive);
    response = await callFactoryd(endpoint, "POST", `/api/runs/${runId}/resolve-conflicts`, {
      body: { actor: RESOLVE_CONFLICTS_ACTOR, ...(trimmed ? { text: trimmed } : {}) },
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    });
  } catch (err) {
    if (err instanceof FactorydConnectError) throw new ResolveConflictsCommandError(err.message);
    throw err;
  }
  if (!response.ok) throw new ResolveConflictsCommandError(await responseErrorMessage(response));
  const answer = (await response.json().catch(() => undefined)) as { conflictResolution?: { round?: number; outcome?: string } } | undefined;
  const started = answer?.conflictResolution;
  const kind = started?.outcome === "verify" ? "verify" : "merge conflict fix";
  return `started a ${kind} round for run ${runId}${started?.round === undefined ? "" : ` (round ${started.round})`}; the run resumes`;
}
