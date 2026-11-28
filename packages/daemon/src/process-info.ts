import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * A factoryd command line contains a `factoryd` token (a script or process named
 * factoryd), or is the factory CLI running `start` (`.../factory start` or
 * `.../dist/cli.js start`).
 */
export const FACTORYD_COMMAND_PATTERN =
  /(?:^|[\s/])factoryd(?:\.js)?(?:\s|$)|(?:^|[\s/])(?:factory|dist\/cli\.js)\s+start(?:\s|$)/;

/** The Agent SDK's bundled claude binary, running in streaming mode. */
export const CLAUDE_BINARY_MARKER = "claude-agent-sdk";
export const CLAUDE_STREAM_ARG = "--output-format stream-json";

export function isFactorydCommand(command: string | undefined): boolean {
  return command !== undefined && FACTORYD_COMMAND_PATTERN.test(command);
}

export function isClaudeCommand(command: string | undefined): boolean {
  return (
    command !== undefined && command.includes(CLAUDE_BINARY_MARKER) && command.includes(CLAUDE_STREAM_ARG)
  );
}

/** True when a process with this pid exists (signal 0), including one we may not signal. */
export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Full command line from `ps -p <pid> -o command=`, or undefined when the pid is gone. */
export async function getProcessCommand(pid: number): Promise<string | undefined> {
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    const { stdout } = await execFileAsync("ps", ["-p", String(pid), "-o", "command="]);
    const command = stdout.trim();
    return command === "" ? undefined : command;
  } catch {
    return undefined;
  }
}
