import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildOpenUrl } from "./http/auth.js";
import { type InstanceInfo, isLiveInstance, readInstance } from "./instance.js";

export const OPEN_COMMAND_NAME = "open";
export const OPEN_PRINT_FLAG = "print";
/** macOS opener for URLs in the default browser. */
export const BROWSER_OPENER = "open";

export class OpenCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpenCommandError";
  }
}

export interface OpenCommandOptions {
  home: string;
  /** Print the URL without launching a browser. */
  print?: boolean;
  write?: (text: string) => void;
  launch?: (url: string) => Promise<void>;
  isLive?: (info: InstanceInfo) => Promise<boolean>;
}

const execFileAsync = promisify(execFile);

async function launchBrowser(url: string): Promise<void> {
  await execFileAsync(BROWSER_OPENER, [url]);
}

/** The bootstrap URL of the running factoryd. Throws OpenCommandError when there is none. */
export async function resolveOpenUrl(
  home: string,
  isLive: (info: InstanceInfo) => Promise<boolean> = isLiveInstance,
): Promise<string> {
  const info = await readInstance(home);
  if (!info) throw new OpenCommandError("factoryd is not running (no factoryd.json); start it with `factory start`");
  if (!(await isLive(info))) {
    throw new OpenCommandError(`factoryd.json names pid ${info.pid}, which is not a running factoryd`);
  }
  if (info.port === undefined || info.token === undefined) {
    throw new OpenCommandError(
      "factoryd.json has no port or token; factoryd is still starting or predates the HTTP server (restart it)",
    );
  }
  return buildOpenUrl(info.port, info.token);
}

/** `factory open [--print]`: prints the URL and, unless print is set, opens it in the browser. */
export async function runOpenCommand(options: OpenCommandOptions): Promise<string> {
  const url = await resolveOpenUrl(options.home, options.isLive);
  const write = options.write ?? ((text: string) => process.stdout.write(text));
  write(`${url}\n`);
  if (!options.print) await (options.launch ?? launchBrowser)(url);
  return url;
}
