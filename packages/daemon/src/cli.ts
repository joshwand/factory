#!/usr/bin/env node
import { parseArgs } from "node:util";
import { Store, loadGlobalConfig, resolveFactoryHome } from "@factory/core";
import path from "node:path";
import { installSignalHandlers, startFactoryd, STATE_DB_FILENAME } from "./factoryd.js";
import { InstanceAlreadyRunningError, stopInstance } from "./instance.js";
import { OPEN_COMMAND_NAME, OPEN_PRINT_FLAG, OpenCommandError, runOpenCommand } from "./open.js";
import { DEFAULT_PRUNE_MAX_AGE_MS, parseDuration, pruneWorktrees } from "./prune.js";
import { REPLY_COMMAND_NAME, ReplyCommandError, runReplyCommand } from "./reply.js";
import { addProject, removeProject } from "./projects-config.js";

const USAGE = `usage: factory <command>

  start                         run factoryd in the foreground
  stop                          stop the running factoryd
  ${OPEN_COMMAND_NAME} [--${OPEN_PRINT_FLAG}]                open the web app (--${OPEN_PRINT_FLAG} only prints its URL)
  ${REPLY_COMMAND_NAME} <run-id> <text...>       answer a run's open question (a lone - as the text reads stdin)
  projects add <path>           add a project to config.yml
  projects list                 list configured projects
  projects remove <path>        remove a project from config.yml
  worktrees prune [--max-age <duration>]
                                remove worktrees of aborted or blocked runs older than
                                the duration (30m, 12h, 7d, 2w; default 7d)
`;

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

async function main(argv: string[]): Promise<void> {
  const home = resolveFactoryHome();
  const [command, sub, ...rest] = argv;
  switch (command) {
    case "start": {
      try {
        const daemon = await startFactoryd({ home, stdout: true });
        installSignalHandlers(daemon);
      } catch (err) {
        if (err instanceof InstanceAlreadyRunningError) fail(err.message);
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
      const { values } = parseArgs({ args, options: { [OPEN_PRINT_FLAG]: { type: "boolean" } } });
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
        const { values } = parseArgs({ args: rest, options: { "max-age": { type: "string" } } });
        const maxAgeMs = values["max-age"] ? parseDuration(values["max-age"]) : DEFAULT_PRUNE_MAX_AGE_MS;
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
