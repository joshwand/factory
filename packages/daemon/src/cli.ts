#!/usr/bin/env node
import { type ParseArgsConfig, parseArgs } from "node:util";
import { Store, loadGlobalConfig, resolveFactoryHome } from "@factory/core";
import path from "node:path";
import { FALLBACK_REASON_ENV_VAR, FALLBACK_VERSION_ENV_VAR } from "./build-backup.js";
import { installSignalHandlers, startFactoryd, STATE_DB_FILENAME } from "./factoryd.js";
import { DETACH_FLAG, DetachError, START_COMMAND_NAME, detachedOutPath, startDetached, takeDetachedMarker } from "./detach.js";
import { InstanceAlreadyRunningError, stopInstance } from "./instance.js";
import { logFilePath } from "./logger.js";
import { OPEN_COMMAND_NAME, OPEN_PRINT_FLAG, OpenCommandError, runOpenCommand } from "./open.js";
import { DEFAULT_PRUNE_MAX_AGE_MS, DurationError, formatDuration, parseDuration, pruneWorktrees } from "./prune.js";
import {
  APPROVE_COMMAND_NAME,
  APPROVE_NO_WAIT_FLAG,
  APPROVE_WAIT_TIMEOUT_FLAG,
  ApproveCommandError,
  DEFAULT_APPROVE_WAIT_TIMEOUT_MS,
  runApproveCommand,
} from "./approve.js";
import {
  RESUME_BUDGET_FLAG,
  RESUME_COMMAND_NAME,
  RESUME_MINUTES_FLAG,
  RESUME_PROJECT_FLAG,
  RESUME_RUN_FLAG,
  RESUME_TURNS_FLAG,
  ResumeCommandError,
  runResumeCommand,
} from "./resume.js";
import { REPLY_COMMAND_NAME, ReplyCommandError, runReplyCommand } from "./reply.js";
import { RESOLVE_CONFLICTS_COMMAND_NAME, ResolveConflictsCommandError, runResolveConflictsCommand } from "./resolve-conflicts.js";
import {
  DEFAULT_RESTART_WAIT_TIMEOUT_MS,
  RESTART_COMMAND_NAME,
  RESTART_NOW_FLAG,
  RESTART_WAIT_TIMEOUT_FLAG,
  RestartError,
  runRestart,
} from "./restart.js";
import { addProject, removeProject } from "./projects-config.js";

const USAGE = `usage: factory <command>

  ${START_COMMAND_NAME} [--${DETACH_FLAG}]              run factoryd in the foreground (--${DETACH_FLAG}: in the background,
                                logging to FACTORY_HOME/logs/; returns once it answers)
  stop                          stop the running factoryd
  ${RESTART_COMMAND_NAME} [--${RESTART_NOW_FLAG}] [--${RESTART_WAIT_TIMEOUT_FLAG} <duration>]
                                wait until no step or run is in flight (--${RESTART_NOW_FLAG} skips the wait;
                                default timeout ${formatDuration(DEFAULT_RESTART_WAIT_TIMEOUT_MS)}), stop factoryd and start it detached
                                from the current build
  ${OPEN_COMMAND_NAME} [--${OPEN_PRINT_FLAG}]                open the web app (--${OPEN_PRINT_FLAG} only prints its URL)
  ${REPLY_COMMAND_NAME} <run-id> <text...>       answer a run's open question (a lone - as the text reads stdin)
  ${RESOLVE_CONFLICTS_COMMAND_NAME} <run-id> [comment...]  start a fix round for the conflict a refused merge hit (a lone - as the comment reads stdin)
  ${APPROVE_COMMAND_NAME} <run-id> [--${APPROVE_NO_WAIT_FLAG}] [--${APPROVE_WAIT_TIMEOUT_FLAG} <duration>]
                                approve an awaiting-human run and wait for the merge (--${APPROVE_NO_WAIT_FLAG}
                                returns once merging starts; default timeout ${formatDuration(DEFAULT_APPROVE_WAIT_TIMEOUT_MS)});
                                exits non-zero when the merge is refused; on an awaiting-plan run
                                it approves the plan and returns at once
  ${RESUME_COMMAND_NAME} <task-id> [--${RESUME_RUN_FLAG} N] [--${RESUME_PROJECT_FLAG} slug] [--${RESUME_TURNS_FLAG} N] [--${RESUME_MINUTES_FLAG} N] [--${RESUME_BUDGET_FLAG} USD]
                                resume the task's blocked run from the step that blocked it, in its
                                worktree (--${RESUME_TURNS_FLAG} and --${RESUME_MINUTES_FLAG} apply to that step only, --${RESUME_BUDGET_FLAG}
                                adds to the run budget; --${RESUME_RUN_FLAG} picks the run number)
  projects add <path>           add a project to config.yml
  projects list                 list configured projects
  projects remove <path>        remove a project from config.yml
  worktrees prune [--max-age <duration>]
                                remove worktrees of aborted or blocked runs older than
                                the duration (30m, 12h, 7d, 2w; default 7d)
`;

const USAGE_HINT = "run `factory help` for usage";

/** Reads and removes the markers a restart sets when it starts the previous build after the new one failed. */
function takeFallback(env: NodeJS.ProcessEnv): { fallbackReason?: string; version?: string } {
  const reason = env[FALLBACK_REASON_ENV_VAR];
  const version = env[FALLBACK_VERSION_ENV_VAR];
  delete env[FALLBACK_REASON_ENV_VAR];
  delete env[FALLBACK_VERSION_ENV_VAR];
  return { ...(reason ? { fallbackReason: reason } : {}), ...(version ? { version } : {}) };
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

/**
 * parseArgs with a one-line failure for bad input. The configs passed here are fixed, so
 * anything parseArgs throws is about the arguments (unknown option, stray positional,
 * missing option value).
 */
function parseCommandArgs<T extends ParseArgsConfig>(config: T): ReturnType<typeof parseArgs<T>> {
  try {
    return parseArgs(config);
  } catch (err) {
    fail(`${(err as Error).message}; ${USAGE_HINT}`);
  }
}

/** parseDuration with a one-line failure naming the flag. */
function parseDurationFlag(flag: string, text: string): number {
  try {
    return parseDuration(text);
  } catch (err) {
    if (err instanceof DurationError) fail(`--${flag}: ${err.message}; ${USAGE_HINT}`);
    throw err;
  }
}

async function main(argv: string[]): Promise<void> {
  const home = resolveFactoryHome();
  const [command, sub, ...rest] = argv;
  switch (command) {
    case START_COMMAND_NAME: {
      const args = [sub, ...rest].filter((a): a is string => a !== undefined);
      const { values } = parseCommandArgs({ args, options: { [DETACH_FLAG]: { type: "boolean" } } });
      try {
        if (values[DETACH_FLAG] === true) {
          const started = await startDetached({ home });
          process.stdout.write(
            `factoryd started in the background: pid ${started.pid}, version ${started.version}, port ${started.port}\n` +
              `logs: ${logFilePath(home)} (stdout and stderr: ${detachedOutPath(home)})\n`,
          );
          return;
        }
        const detached = takeDetachedMarker(process.env);
        const daemon = await startFactoryd({
          home,
          stdout: !detached,
          watchBuild: true,
          ...takeFallback(process.env),
        });
        installSignalHandlers(daemon);
      } catch (err) {
        if (err instanceof InstanceAlreadyRunningError || err instanceof DetachError) fail(err.message);
        throw err;
      }
      return;
    }
    case RESTART_COMMAND_NAME: {
      const args = [sub, ...rest].filter((a): a is string => a !== undefined);
      const { values } = parseCommandArgs({
        args,
        options: { [RESTART_NOW_FLAG]: { type: "boolean" }, [RESTART_WAIT_TIMEOUT_FLAG]: { type: "string" } },
      });
      const waitTimeout = values[RESTART_WAIT_TIMEOUT_FLAG];
      try {
        const line = await runRestart({
          home,
          now: values[RESTART_NOW_FLAG] === true,
          waitTimeoutMs: waitTimeout ? parseDurationFlag(RESTART_WAIT_TIMEOUT_FLAG, waitTimeout) : DEFAULT_RESTART_WAIT_TIMEOUT_MS,
        });
        process.stdout.write(`${line}\n`);
      } catch (err) {
        if (err instanceof RestartError || err instanceof DetachError || err instanceof InstanceAlreadyRunningError) {
          fail(err.message);
        }
        throw err;
      }
      return;
    }
    case "stop": {
      const result = await stopInstance(home);
      switch (result.status) {
        case "not-running":
          fail("factoryd is not running (no factoryd.json)");
        // falls through (fail never returns)
        case "stale":
          fail(`factoryd.json names pid ${result.info.pid}, which is not a running factoryd; nothing signalled`);
        // falls through
        case "timeout":
          fail(`sent SIGTERM to factoryd (pid ${result.info.pid}) but it is still running`);
        // falls through
        case "stopped":
          process.stdout.write(`factoryd stopped (pid ${result.info.pid})\n`);
      }
      return;
    }
    case OPEN_COMMAND_NAME: {
      const args = [sub, ...rest].filter((a): a is string => a !== undefined);
      const { values } = parseCommandArgs({ args, options: { [OPEN_PRINT_FLAG]: { type: "boolean" } } });
      try {
        await runOpenCommand({ home, print: values[OPEN_PRINT_FLAG] === true });
      } catch (err) {
        if (err instanceof OpenCommandError) fail(err.message);
        throw err;
      }
      return;
    }
    case REPLY_COMMAND_NAME: {
      try {
        const line = await runReplyCommand({ home, args: [sub, ...rest].filter((a): a is string => a !== undefined) });
        process.stdout.write(`${line}\n`);
      } catch (err) {
        if (err instanceof ReplyCommandError) fail(err.message);
        throw err;
      }
      return;
    }
    case RESOLVE_CONFLICTS_COMMAND_NAME: {
      try {
        const line = await runResolveConflictsCommand({ home, args: [sub, ...rest].filter((a): a is string => a !== undefined) });
        process.stdout.write(`${line}\n`);
      } catch (err) {
        if (err instanceof ResolveConflictsCommandError) fail(err.message);
        throw err;
      }
      return;
    }
    case APPROVE_COMMAND_NAME: {
      const args = [sub, ...rest].filter((a): a is string => a !== undefined);
      const { values, positionals } = parseCommandArgs({
        args,
        allowPositionals: true,
        options: { [APPROVE_NO_WAIT_FLAG]: { type: "boolean" }, [APPROVE_WAIT_TIMEOUT_FLAG]: { type: "string" } },
      });
      const waitTimeout = values[APPROVE_WAIT_TIMEOUT_FLAG];
      try {
        const text = await runApproveCommand({
          home,
          args: positionals,
          noWait: values[APPROVE_NO_WAIT_FLAG] === true,
          waitTimeoutMs: waitTimeout ? parseDurationFlag(APPROVE_WAIT_TIMEOUT_FLAG, waitTimeout) : DEFAULT_APPROVE_WAIT_TIMEOUT_MS,
        });
        process.stdout.write(`${text}\n`);
      } catch (err) {
        if (err instanceof ApproveCommandError) fail(err.message);
        throw err;
      }
      return;
    }
    case RESUME_COMMAND_NAME: {
      const args = [sub, ...rest].filter((a): a is string => a !== undefined);
      const { values, positionals } = parseCommandArgs({
        args,
        allowPositionals: true,
        options: {
          [RESUME_RUN_FLAG]: { type: "string" },
          [RESUME_PROJECT_FLAG]: { type: "string" },
          [RESUME_TURNS_FLAG]: { type: "string" },
          [RESUME_MINUTES_FLAG]: { type: "string" },
          [RESUME_BUDGET_FLAG]: { type: "string" },
        },
      });
      try {
        const line = await runResumeCommand({
          home,
          args: positionals,
          ...(values[RESUME_RUN_FLAG] === undefined ? {} : { runNumber: values[RESUME_RUN_FLAG] }),
          ...(values[RESUME_PROJECT_FLAG] === undefined ? {} : { project: values[RESUME_PROJECT_FLAG] }),
          ...(values[RESUME_TURNS_FLAG] === undefined ? {} : { turns: values[RESUME_TURNS_FLAG] }),
          ...(values[RESUME_MINUTES_FLAG] === undefined ? {} : { minutes: values[RESUME_MINUTES_FLAG] }),
          ...(values[RESUME_BUDGET_FLAG] === undefined ? {} : { budget: values[RESUME_BUDGET_FLAG] }),
        });
        process.stdout.write(`${line}\n`);
      } catch (err) {
        if (err instanceof ResumeCommandError) fail(err.message);
        throw err;
      }
      return;
    }
    case "projects": {
      if (sub === "list") {
        const config = await loadGlobalConfig(home);
        if (!config.ok) fail(config.errors.map((e) => `${e.file}: ${e.message}`).join("\n"));
        for (const p of config.value.projects) process.stdout.write(`${p}\n`);
        return;
      }
      const target = rest[0];
      if ((sub === "add" || sub === "remove") && target) {
        if (sub === "add") {
          const r = await addProject(home, target);
          process.stdout.write(r.added ? `added ${r.path}\n` : `already listed: ${r.path}\n`);
        } else {
          const r = await removeProject(home, target);
          process.stdout.write(r.removed ? `removed ${r.path}\n` : `not listed: ${r.path}\n`);
        }
        return;
      }
      break;
    }
    case "worktrees": {
      if (sub === "prune") {
        const { values } = parseCommandArgs({ args: rest, options: { "max-age": { type: "string" } } });
        const maxAgeMs = values["max-age"] ? parseDurationFlag("max-age", values["max-age"]) : DEFAULT_PRUNE_MAX_AGE_MS;
        const store = Store.open(path.join(home, STATE_DB_FILENAME));
        try {
          const pruned = await pruneWorktrees(store, maxAgeMs);
          for (const r of pruned) process.stdout.write(`pruned ${r.worktreePath} (${r.branch}, run ${r.runId})\n`);
          process.stdout.write(`${pruned.length} worktree(s) pruned\n`);
        } finally {
          store.close();
        }
        return;
      }
      break;
    }
  }
  process.stderr.write(USAGE);
  process.exit(command === undefined || command === "help" ? 0 : 2);
}

main(process.argv.slice(2)).catch((err: unknown) => {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
});
