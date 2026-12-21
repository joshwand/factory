# Troubleshooting

When factory misbehaves, start by finding out where it keeps its state, then look for your symptom in the cases below. Each case gives the symptom, the cause and the fix, and names the source file the text was checked against.

## Where things live

Everything below is under `FACTORY_HOME`, which is `~/.factory` unless the variable is set. Keep `FACTORY_HOME` set the same way in every shell where you run `factory` commands, or the command looks at a different home and reports that factoryd is not running.

| Path | What it holds |
|---|---|
| `logs/factoryd.log` | factoryd's log, one line per event: `<ISO time> LEVEL message {json fields}`, for example `2026-01-05T10:00:00.000Z WARN project disabled {"path":"...","errors":[...]}`. |
| `logs/factoryd.out` | Standard output and error of a factoryd started with `factory start --detach` (and of the one `factory restart` starts). Crashes and warnings from Node land here, not in `factoryd.log`. |
| `factoryd.json` | The running factoryd's pid, version, start time, port and API token. It exists only while factoryd runs. The file has mode 0600 and holds a secret, so never paste it into an issue or a chat. |
| `state.db` | The run database (SQLite): runs, steps, questions and more. |
| `config.yml` | Global settings: projects, `webPort`, default models and budgets. |
| `session-secret` | The secret behind the web app's sign-in cookie. Also a secret. |
| `worktrees/<project>/<task-id>-r<n>/` | The git worktree of one run, on the branch `factory/<task-id>-r<n>`. |
| `runs/<run-id>/evidence/` | What the run's agents saved as proof, and `evidence.md`. A later round (after a send-back or a fix) writes to `evidence/round-<n>/`. |

`<run-id>` is the run's id in the database (the number in the Runs view and in `factory approve <run-id>`). `<n>` in a worktree name is the run's number for that task.

To look in the database without risking a change, open it read-only:

```bash
sqlite3 -readonly "$FACTORY_HOME/state.db" \
  "select id, task_id, state, datetime(updated_at/1000, 'unixepoch') from runs order by id desc limit 10;"
sqlite3 -readonly "$FACTORY_HOME/state.db" \
  "select id, run_id, role, state from steps where run_id = 1;"
sqlite3 -readonly "$FACTORY_HOME/state.db" ".schema questions"
```

Do not edit `state.db` while factoryd runs.

To read the log while factoryd runs, `tail -f "$FACTORY_HOME/logs/factoryd.log"`. A foreground `factory start` also prints each line to the terminal.

Checked against: `packages/daemon/src/logger.ts`, `detach.ts`, `instance.ts`, `factoryd.ts`, `packages/core/src/config/home.ts`, `packages/core/src/git/worktrees.ts` (`runWorktreePath`), `packages/core/src/engine/prepare.ts` (`evidenceOutputDir`).

## Stopping and starting factoryd

| Command | Use it when |
|---|---|
| `factory start --detach` | Nothing is running and you want factoryd in the background. |
| `factory restart` | factoryd is running and you rebuilt (`pnpm build`), or its state looks wrong and you want a clean start without losing work. |
| `factory stop` | You want factoryd down and left down. |
| `factory start` | You want factoryd in the foreground, with its log lines on the terminal, to watch a problem as it happens. |

### factory stop

Reads the pid in `factoryd.json`, checks that the process is a factoryd, sends it SIGTERM and waits up to 15 seconds for it to exit. It prints one of four results:

| Output | Meaning |
|---|---|
| `factoryd stopped (pid <pid>)` | factoryd exited. |
| `factoryd is not running (no factoryd.json)` | There is no `factoryd.json` in this `FACTORY_HOME`. Exit code 1. |
| `factoryd.json names pid <pid>, which is not a running factoryd; nothing signalled` | The file is stale (see the first case below). Nothing was killed. Exit code 1. |
| `sent SIGTERM to factoryd (pid <pid>) but it is still running` | factoryd did not exit within 15 seconds. Look at the end of `logs/factoryd.log`; run `factory stop` again, and only if it stays up send the signal yourself. Exit code 1. |

On SIGTERM factoryd marks every running step as interrupted, stops its watchers and web server, and removes `factoryd.json`. The next factoryd resumes those runs; a step that has been interrupted three times blocks its run with `<role> was interrupted 3 times; not rerunning`.

### factory start

Runs factoryd in the foreground and prints its log lines to the terminal. A second start in the same `FACTORY_HOME` is refused: `factoryd is already running (pid <pid>, started <time>, version <version>)`. Ctrl-C shuts it down the same way SIGTERM does.

### factory start --detach

Starts factoryd in the background, then waits up to 60 seconds for it to answer on its port. On success it prints:

```
factoryd started in the background: pid <pid>, version <version>, port <port>
logs: <FACTORY_HOME>/logs/factoryd.log (stdout and stderr: <FACTORY_HOME>/logs/factoryd.out)
```

If the new factoryd exits first, or does not answer in time, the command prints the reason and the last 20 lines of `factoryd.out` and `factoryd.log`, and exits 1. The usual causes are a port that is already taken (`listen EADDRINUSE`, covered in the [README quick start](../README.md#3-register-the-project-and-start-factory)) and an invalid `config.yml`.

### factory restart

Waits until no step is running and no run is in the middle of work, stops factoryd, and starts a detached one from the build on disk. Use it after `pnpm build`. Options:

- `--now` skips the wait. Running steps are interrupted and resume after the restart.
- `--wait-timeout <duration>` changes how long it waits (default 30 minutes; `30s`, `10m`, `2h`). When the time runs out it gives up without restarting and prints `gave up after <time> waiting for running work: ...`.

With no `factoryd.json`, or a stale one, it only starts a new factoryd. If the new build fails to start, it starts the backup copy of the previous build, prints `the new build failed to start (<reason>); starting the previous build`, and exits non-zero with `the new build failed to start (<reason>); started the previous build instead: ...`. factoryd also watches `packages/*/dist` and restarts itself onto a newer build when idle, unless `restartOnNewBuild` is false in `config.yml`.

Checked against: `packages/daemon/src/cli.ts`, `instance.ts` (`stopInstance`, `DEFAULT_STOP_TIMEOUT_MS`), `detach.ts`, `restart.ts`, `shutdown.ts`, `factoryd.ts`, `build-watcher.ts`.

## factoryd is not running, or `factoryd.json` is stale

Symptom: a CLI command fails with one of these messages:

- ``factoryd is not running (no factoryd.json); start it with `factory start` ``
- `factoryd.json names pid <pid>, which is not a running factoryd`
- `factoryd.json has no port or token; factoryd is still starting (retry shortly)`
- `could not reach factoryd on port <port>: ...`

The web app does not load. `factory stop` prints `factoryd.json names pid <pid>, which is not a running factoryd; nothing signalled`.

Cause: factoryd was never started in this `FACTORY_HOME` (check that `echo $FACTORY_HOME` is what you expect), or it died without cleaning up (a killed process, a crash, a reboot) and left `factoryd.json` behind. A file counts as live only when its pid exists and that process's command line is a factoryd, so a pid reused by another program is also stale. The third message appears for a few seconds while factoryd starts.

Fix: run `factory start --detach` (or `factory restart`, which starts a new one when the file is missing or stale). The new factoryd replaces the stale file and logs `recovered stale factoryd.json` at WARN level with the old pid. It also marks steps the dead factoryd left running as interrupted (`steps left running by a dead factoryd marked interrupted`), and the runs resume. If `start --detach` fails, read the output it prints and `logs/factoryd.out`.

If the web app shows an old version after a rebuild, factoryd is still running the earlier build. Its log has `newer build on disk`, then either `restarting onto newer build`, or a reason it did not: `not restarting onto the newer build` (the new build does not load) or `restart onto newer build failed`. It retries after a growing delay. Run `factory restart` to do it by hand and see the error.

Checked against: `packages/daemon/src/factoryd-client.ts`, `instance.ts` (`isLiveInstance`, `acquireInstance`), `factoryd.ts`, `build-watcher.ts`.

## A project is not being watched

Symptom: a task assigned to `@factory` in the ready status does not start a run, and the board shows one of these banners for the project:

- `Project disabled: <reason>`
- `Watcher is down: factory is not picking up tasks (<reason>)`
- `Project is not being watched`
- `Watcher status unknown`

Cause and fix, by banner:

- `Project disabled: <reason>`: factoryd could not load the project, so it did not start a watcher. The reason is the first thing to read; it names the file and field, such as a missing `factory.yml`, an invalid `statusMap`, or a missing Backlog.md configuration. The same text is in `logs/factoryd.log` as `project disabled {"path": ..., "errors": [...]}`. Fix the file, then run `factory restart` so factoryd loads the project again (factoryd reloads the project list when `config.yml` changes, not when a project's own files do).
- `Watcher is down: factory is not picking up tasks (<reason>)`: the `backlog --watch` process for the project exited (the reason starts with `backlog watch exited (<code>)` followed by its error output) or could not be started (`backlog watch spawn failed`). factoryd starts it again after 0.5 seconds, doubling the wait after each failure up to 30 seconds, so the banner can come and go. Most often the `backlog` command is not on the `PATH` of the shell that started factoryd, or the Backlog.md folder is broken. Run `backlog --version` and `backlog task list --plain` in the project, fix what they show, and run `factory restart` if the banner stays.
- `Project is not being watched`: the project is enabled but factoryd has no watcher for it, which is only expected for a moment during start or after a config change. If it stays, run `factory restart`.
- `Watcher status unknown`: the project data the web app received had no watcher status. Reload the page; if it stays, check that factoryd runs and is the same build as the web app (`factory restart`).
- A project missing from the board entirely is not in `config.yml`. Run `factory projects list`, then `factory projects add <path>`.

A failure while handling one of the watcher's task lists (unreadable output, a git error) also sets the project's error to `watcher: <message>` and logs `project watcher error {"error": ...}`. The next good update clears it.

Checked against: `packages/web/src/lib/warnings.ts`, `packages/daemon/src/projects-sync.ts`, `factoryd.ts`, `packages/core/src/watcher/manager.ts` (`statusOf`), `project-watcher.ts` (`scheduleRestart`, `fail`), `packages/daemon/src/http/api-routes.ts` (the projects route).

## The main checkout is off the base branch

Symptom: the board shows a red banner like

```
Main checkout is on branch "feature-x", not base branch "main"; no new runs start and backlog writes are held until it is back on base.
```

New tasks you move to the ready status do not start. A task in that state shows `Main checkout is on branch "feature-x", not base branch "main"; no new runs start until it is back on base.` as its hold. A detached checkout reads `Main checkout is on a detached HEAD, not base branch ...` instead. If a run is approved while the checkout is off base, the merge is refused with `The main checkout is not on the base branch` (detail: `the main checkout is on <branch>, not <base>`).

Cause: the project's main checkout, the folder you added with `factory projects add`, has a different branch checked out (or a detached HEAD) than `baseBranch` in `factory.yml` (default `main`). factory writes task updates and merges into that checkout, so it refuses to touch it while it is on another branch.

Fix: put the checkout back on the base branch.

```bash
cd <project>
git switch main     # your baseBranch
```

factory re-checks the checkout every 5 seconds; the banner clears and held tasks start without a restart. Approve again if a merge was refused.

What happens to writes made meanwhile: factory keeps task updates (status, comments, notes, plans) in a queue in memory and applies them, in order, with the next backlog write after the checkout is back on base. The queue is not saved to disk. If factoryd stops or restarts while writes are held, those writes are lost, and the task files can disagree with the run until the next update. Switch back before you restart factoryd. Creating a task fails outright while the checkout is off base: `cannot create a task: <path> is on <branch>, not <base>`.

Checked against: `packages/core/src/watcher/evaluate.ts` (banner), `trigger.ts` (hold text), `packages/core/src/engine/constants.ts` (`MERGE_REFUSAL`, `MERGE_DETAIL`), `packages/web/src/components/ApproveActions.tsx` (`REFUSAL_REASON_LABELS`), `packages/core/src/backlog/adapter.ts` and `queue.ts` (`InMemoryWriteQueue`, `write`).

## A run is blocked

Symptom: the run's card shows Blocked, and the task page shows `Blocked because: <reason>` with Abort, Retry and Resume buttons. The run does nothing more on its own.

Cause: a step ended in a way factory will not carry on from by itself. The reason is the exact message the step raised. The common ones:

| Reason starts with | What it means and what to do |
|---|---|
| `run budget of $<n> is spent` | The run used its `budgets.perRunUsd`. Resume with more budget (see below). |
| `turn limit reached (max turns)`, `budget limit reached (max budget)`, `factory turn limit reached`, `factory wall-clock limit reached` | The step hit a limit. Resume with `--turns`, `--minutes` or `--budget`. |
| `<role> was interrupted 3 times; not rerunning` | factoryd stopped during that step three times. Find out why factoryd keeps stopping (`logs/factoryd.log`), then resume. |
| `setup command "<cmd>" exited with code <n> (output: <log> under the factory home)` or `... timed out after <ms> ms` | A `worktree.setup` command failed. Read the named log, fix the command or the environment, then Retry (a new run) or Resume. |
| `worktree.copyFiles entry "<file>" does not exist in the main checkout` | `factory.yml` lists a file that is not in your checkout. Create the file or remove the entry, then Retry. |
| `the fix for the merge conflict left the merge unresolved (...)` with `conflict markers remain` | The agent did not finish resolving a merge conflict. Open the run's worktree, resolve and commit by hand or Retry. |
| `agent changed files under the backlog folder and they could not be reverted: <paths>` | An agent edited task files; factory could not undo it. Check `git status` in the worktree. |
| `the dev server did not start: <message>` | The verify step could not start the app. Check the `verify.app` settings in `factory.yml`. |
| `the repo gives verify no documented way to drive the real app: ...` | The project has no `CLAUDE.md`, `AGENTS.md`, verification skill or `verify.app.instructions`. Add one, then Resume. |
| `the plan session did not return a valid plan` | The plan session ended without its structured plan. Retry. |
| `project <path> is not available (disabled or invalid config)` | See the project banners above. |
| anything else, including the text of a failed session | The agent's session ended in an error; see the next case. |

The Blocked-because text is the full message, so copy it when you ask for help. The logs also have it: `run blocked` and `step failed` lines in `logs/factoryd.log`. Evidence the agents saved is under `runs/<run-id>/evidence/`.

Fix, in order of preference:

1. Resume keeps the run's worktree and continues from the step that blocked it. In the web app press Resume, optionally filling in turns, minutes or an amount to add to the run budget. On the command line:

   ```bash
   factory resume <task-id>
   factory resume <task-id> --turns 80 --minutes 45 --budget 5
   ```

   `--turns` and `--minutes` apply to the resumed step only; `--budget` is added to the run's budget in USD. Add `--run <n>` when the task has several blocked runs and `--project <slug>` when several projects have the same task id.
2. Retry aborts the blocked run and queues a fresh run for the same task. Use it when the worktree or the plan is the problem.
3. Abort ends the run without starting another.

Blocked and aborted runs keep their worktrees so you can look inside. `factory worktrees prune` removes those older than 7 days (`--max-age 12h`, `2w` and so on change the age) along with their branches.

Checked against: `packages/web/src/components/BlockedActions.tsx`, `packages/daemon/src/resume.ts`, `prune.ts`, `packages/core/src/engine/engine.ts` (`BlockRun` sites, `failureReason`), `constants.ts` (`LIMIT_SUBTYPES`, `FACTORY_LIMIT_REASONS`, `MAX_STEP_ATTEMPTS`, `VERIFY_BLOCK`, `PLAN_BLOCK`), `prepare.ts`, `sync.ts`.

## A run failed on a Claude Code login

Symptom: a run is blocked right after a step started, and the `Blocked because` text is whatever the Claude Code CLI said about its login or the account. Its wording depends on the Claude Code release and on what is wrong (logged out, expired login, a usage limit), so this page does not list the messages. factory has no login-specific check: when a session ends in an error, factory blocks the run with the session's own error text. If the session produced no result at all, the reason is `query ended without a result message`, followed by the last of the CLI's error output.

Cause: the session ran as factoryd, not as you. Each session starts the `claude` CLI with an environment built from factoryd's own, passing only `PATH`, `HOME`, `USER`, `SHELL`, `TMPDIR`, `LANG`, `TERM` and the `ASDF_*` settings, plus any names listed in `worktree.envAllow` in `factory.yml`, and never `ANTHROPIC_API_KEY` (it is dropped even if listed). So a session uses the login stored under the `HOME` of the user that runs factoryd. It fails when that user never ran `claude` to log in, when the login has expired, or when factoryd was started with a different `HOME` or user than the shell where you use `claude`.

A related case: if a step's session runs on some other credential than the subscription login, factoryd logs `step session did not use the subscription login {"authSource": "..."}` at WARN level, and the task page shows `Not the subscription login (credential source: <source>)` next to the step. That is a billing warning, not a block.

Fix:

1. As the same OS user that runs factoryd, run `claude` and log in (or `/login` inside it). Confirm that `HOME` is the same one factoryd uses.
2. If you changed the environment factoryd starts with (a different `HOME`, or a `PATH` that now finds `claude`), run `factory restart --now` from a shell with the right environment, because factoryd keeps the environment it started with. A new login needs no restart: factory does not copy credentials, and each step starts a new CLI process that reads the login at that time.
3. Press Retry, or run `factory resume <task-id>`, on the blocked run.

Checked against: `packages/core/src/engine/engine.ts` (`failureReason`, `credentialWatcher`, `ENGINE_LOG`, and the `extraEnvAllow: ctx.config.worktree.envAllow` argument of each session call), `packages/core/src/runner/sdk-runner.ts` (the error text of a failed session), `runner/env.ts` (`BASE_ENV_ALLOW`, `ENV_DENY`), `packages/web/src/components/TaskParts.tsx` (`authWarning`), `packages/daemon/src/detach.ts` (`detachedEnv`).
