export class DevServerTimeoutError extends Error {
  readonly url: string;
  readonly timeoutMs: number;
  constructor(url: string, timeoutMs: number) {
    super(`dev server did not answer ${url} within ${timeoutMs} ms`);
    this.name = "DevServerTimeoutError";
    this.url = url;
    this.timeoutMs = timeoutMs;
  }
}

export class DevServerEarlyExitError extends Error {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly logPath: string;
  constructor(exitCode: number | null, signal: NodeJS.Signals | null, logPath: string) {
    super(
      `dev server exited before becoming ready (${
        exitCode !== null ? `exit code ${exitCode}` : `signal ${signal}`
      }); see ${logPath}`,
    );
    this.name = "DevServerEarlyExitError";
    this.exitCode = exitCode;
    this.signal = signal;
    this.logPath = logPath;
  }
}
