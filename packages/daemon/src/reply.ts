import { baseUrl } from "./http/auth.js";
import { type InstanceInfo, isLiveInstance, readInstance } from "./instance.js";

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

  const info = await readInstance(options.home);
  if (!info) throw new ReplyCommandError("factoryd is not running (no factoryd.json); start it with `factory start`");
  if (!(await (options.isLive ?? isLiveInstance)(info))) {
    throw new ReplyCommandError(`factoryd.json names pid ${info.pid}, which is not a running factoryd`);
  }
  if (info.port === undefined || info.token === undefined) {
    throw new ReplyCommandError("factoryd.json has no port or token; factoryd is still starting (retry shortly)");
  }
  const origin = baseUrl(info.port);
  let response: Response;
  try {
    response = await (options.fetchFn ?? fetch)(`${origin}/api/runs/${runId}/reply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${info.token}`, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch (err) {
    throw new ReplyCommandError(`could not reach factoryd on port ${info.port}: ${(err as Error).message}`);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as { error?: { message?: string } } | undefined;
    throw new ReplyCommandError(body?.error?.message ?? `factoryd answered ${response.status}`);
  }
  return `replied to run ${runId}; the run resumes`;
}
