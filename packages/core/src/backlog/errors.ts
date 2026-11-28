/** Failure of a `backlog` CLI invocation, carrying everything needed to diagnose it. */
export class BacklogCommandError extends Error {
  readonly args: readonly string[];
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;

  constructor(init: { args: readonly string[]; exitCode: number; stdout: string; stderr: string }) {
    const detail = (init.stderr.trim() || init.stdout.trim()).slice(0, 500);
    super(`backlog ${init.args.join(" ")} exited with code ${init.exitCode}: ${detail}`);
    this.name = "BacklogCommandError";
    this.args = init.args;
    this.exitCode = init.exitCode;
    this.stdout = init.stdout;
    this.stderr = init.stderr;
  }
}

/** A task lock collision that was still happening after every retry attempt. */
export class BacklogLockError extends BacklogCommandError {
  readonly attempts: number;

  constructor(init: ConstructorParameters<typeof BacklogCommandError>[0] & { attempts: number }) {
    super(init);
    this.name = "BacklogLockError";
    this.attempts = init.attempts;
  }
}

/** The CLI succeeded but its JSON did not match the expected envelope. */
export class BacklogParseError extends Error {
  readonly args: readonly string[];

  constructor(args: readonly string[], message: string) {
    super(`backlog ${args.join(" ")}: ${message}`);
    this.name = "BacklogParseError";
    this.args = args;
  }
}

/** The checkout could not be inspected (not a repo, detached HEAD, git missing). */
export class BacklogCheckoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BacklogCheckoutError";
  }
}
