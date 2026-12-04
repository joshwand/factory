import { FactorydConnectError, callFactoryd, findFactorydEndpoint, responseErrorMessage } from "./factoryd-client.js";
import type { InstanceInfo } from "./instance.js";

export const REPLY_COMMAND_NAME = "reply";
/** A lone `-` as the text argument reads the reply from stdin. */
export const STDIN_MARKER = "-";
const RUN_ID_PATTERN = /^[1-9]\d*$/;
export const REPLY_USAGE = "usage: factory reply <run-id> <text...>  (or `-` as the text to read stdin)";

export class ReplyCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplyCommandError";
  }
}

export interface ReplyCommandOptions {
  home: string;
  /** Arguments after the command name: the run id, then the reply words (or `-`). */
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
 * `factory reply <run-id> <text...>`: posts the reply to the running factoryd. Returns the
 * confirmation line; throws ReplyCommandError with the message to show on any failure.
 */
export async function runReplyCommand(options: ReplyCommandOptions): Promise<string> {
  const [runId, ...words] = options.args;
  if (runId === undefined || !RUN_ID_PATTERN.test(runId) || words.length === 0) {
    throw new ReplyCommandError(REPLY_USAGE);
  }
  const text =
    words.length === 1 && words[0] === STDIN_MARKER ? await (options.readStdin ?? readProcessStdin)() : words.join(" ");

  let response: Response;
  try {
    const endpoint = await findFactorydEndpoint(options.home, options.isLive);
    response = await callFactoryd(endpoint, "POST", `/api/runs/${runId}/reply`, {
      body: { text },
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    });
  } catch (err) {
    if (err instanceof FactorydConnectError) throw new ReplyCommandError(err.message);
    throw err;
  }
  if (!response.ok) throw new ReplyCommandError(await responseErrorMessage(response));
  return `replied to run ${runId}; the run resumes`;
}
