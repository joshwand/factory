# The factory command line

This page lists every `factory` command and option. It is written by hand from the code, so when the code and this page disagree, the code is right and the page needs fixing.

Source of truth: the usage text and the command switch in `packages/daemon/src/cli.ts`, plus the per-command modules next to it (`detach.ts`, `restart.ts`, `open.ts`, `reply.ts`, `resolve-conflicts.ts`, `approve.ts`, `resume.ts`, `prune.ts`, `projects-config.ts`, `instance.ts`, `factoryd-client.ts`).

## Before you start

`factory` is the command installed by the `@factory/daemon` package. From a checkout, run it as `node packages/daemon/dist/cli.js <command>` after `pnpm build`. The examples below write `factory` for either form.

Every command reads the `FACTORY_HOME` environment variable, which names the folder holding `config.yml`, `state.db`, `factoryd.json` and the logs. It defaults to `~/.factory`.

### Exit codes

- 0: the command did what you asked. `factory help` and `factory` with no command also exit 0.
- 1: the command failed. It prints one message on stderr. This covers a missing or unreachable factoryd, a refused request, an unknown option or a bad option value on `start`, `restart`, `open`, `approve`, `resume` and `worktrees prune`, a wrong argument count for `reply`, `resolve-conflicts`, `approve` and `resume`, and an invalid duration.
- 2: the command name is unknown, or `projects` or `worktrees` got a missing or unknown subcommand (or `projects add` and `projects remove` got no path). The usage text is printed on stderr.

The usage text goes to stderr in every case, including the exit 0 of `factory help`.

### Which commands need a running factoryd

| Command | Needs a running factoryd? |
| --- | --- |
| `reply`, `resolve-conflicts`, `approve`, `resume` | Yes. They call its HTTP API and fail with `factoryd is not running (no factoryd.json); start it with `factory start``. |
| `open` | Yes, to read its port and token from `factoryd.json`. |
| `stop` | Yes. With nothing running it exits 1. |
| `restart` | No. With nothing running it only starts a daemon. |
| `start` | No. It starts one, and exits 1 if one is already running. |
| `projects add`, `list`, `remove` | No. They read and edit `config.yml`. |
| `worktrees prune` | No. It reads `state.db` and removes worktrees on disk. |
| `help` | No. |

### Durations

Options that take a `<duration>` accept a whole number followed by one unit: `s` seconds, `m` minutes, `h` hours, `d` days, `w` weeks. Examples: `30s`, `30m`, `12h`, `7d`, `2w`. A bare number such as `5`, a decimal such as `1.5h` or a combined form such as `1h30m` is rejected:

```
$ factory restart --wait-timeout 5x
--wait-timeout: invalid duration "5x" (use e.g. 30m, 12h, 7d, 2w); run `factory help` for usage
```

Defaults:

| Option | Default |
| --- | --- |
| `restart --wait-timeout` | 30m |
| `approve --wait-timeout` | 2h |
| `worktrees prune --max-age` | 7d |

## start

```
factory start [--detach]
```

Runs factoryd, the daemon that watches your projects and drives runs. Without `--detach` it stays in the foreground and logs to the terminal until you press Ctrl-C. With `--detach` it starts factoryd in a new background session, waits until the daemon answers on its port (up to 60 seconds), prints one line with the process id, build version and port, and returns. If a factoryd is already running for this `FACTORY_HOME`, it exits 1 and says so.

| Option | Meaning |
| --- | --- |
| `--detach` | Run in the background. Logs go to `FACTORY_HOME/logs/factoryd.log`, and raw stdout and stderr go to `FACTORY_HOME/logs/factoryd.out`. |

Example:

```
$ factory start --detach
factoryd started in the background: pid 31105, version e66ed42, port 4990
logs: /tmp/t984/home/logs/factoryd.log (stdout and stderr: /tmp/t984/home/logs/factoryd.out)
```

Starting a second one:

```
$ factory start --detach
factoryd is already running (pid 31105, started 2026-12-21T06:54:08.305Z, version e66ed42)
```

## stop

```
factory stop
```

Sends SIGTERM to the running factoryd named in `factoryd.json` and waits up to 15 seconds for it to exit. Runs in flight are interrupted and resume on the next start. It exits 1 when no factoryd is running, when `factoryd.json` names a pid that is not a factoryd (nothing is signalled), or when the daemon is still running after the wait.

It takes no options and does not check its arguments: `factory stop --bogus` ignores the extra argument and stops the daemon.

```
$ factory stop
factoryd stopped (pid 32105)
```

With nothing running:

```
$ factory stop
factoryd is not running (no factoryd.json)
```

## restart

```
factory restart [--now] [--wait-timeout <duration>]
```

Replaces the running factoryd with one started from the build on disk. By default it first waits until no step is running and no run is in a mid-flight state, printing what it waits for and a progress line every minute. It then stops the old daemon and starts a new detached one. If no factoryd is running (or `factoryd.json` is stale), it just starts one. If the new build fails to start, it starts the previous build and exits 1 with a message saying so.

| Option | Meaning |
| --- | --- |
| `--now` | Skip the wait. Running work is interrupted and resumes on the next start. |
| `--wait-timeout <duration>` | How long to wait for running work before giving up. Default 30m. On timeout it exits 1 and leaves the old daemon running. |

Example:

```
$ factory restart
restarted factoryd: e66ed42 (pid 31940) -> e66ed42 (pid 32105), port 4990
```

Skipping the wait:

```
$ factory restart --now
restarted factoryd: e66ed42 (pid 31105) -> e66ed42 (pid 31940), port 4990
```

## open

```
factory open [--print]
```

Opens the web app in your default browser on macOS (it runs `open <url>`). The URL carries the sign-in token from `factoryd.json`, so opening it signs the browser in. The URL is always printed first.

| Option | Meaning |
| --- | --- |
| `--print` | Only print the URL; do not launch a browser. |

Example:

```
$ factory open --print
http://127.0.0.1:4990/?token=<token>
```

With no factoryd running it exits 1:

```
$ factory open --print
factoryd is not running (no factoryd.json); start it with `factory start`
```

## reply

```
factory reply <run-id> <text...>
```

Answers a question an agent asked in a run that is waiting for you. `<run-id>` is the run's numeric id (shown in the web app and in `approve` and `resume` output). The remaining words are joined with single spaces into the reply. If the only word after the run id is a lone `-`, the reply text is read from standard input instead, which suits multi-line answers. On success it prints one line and the run resumes. The command exits 1, with the message factoryd returns, when factoryd is not running, the run does not exist, or the run is not waiting for a reply.

It does not parse options: every word after the run id, including one that starts with `--`, is part of the reply text (`factory reply 7 --help` replies with `--help`).

```
$ factory reply 7 use the existing config loader
replied to run 7; the run resumes
```

From standard input:

```
$ echo "Keep the old behaviour" | factory reply 7 -
replied to run 7; the run resumes
```

The two examples above need a live run with an open question. Without one, the command prints the error factoryd gives. With a daemon and no such run:

```
$ factory reply 1 hi
run 1 does not exist
```

With no daemon:

```
$ factory reply 1 hi
factoryd is not running (no factoryd.json); start it with `factory start`
```

A missing run id or text prints the usage line and exits 1:

```
$ factory reply
usage: factory reply <run-id> <text...>  (or `-` as the text to read stdin)
```

## resolve-conflicts

```
factory resolve-conflicts <run-id> [comment...]
```

Starts a fix round for a run whose merge was refused because of a conflict with the target branch. The run must be waiting for your review, with no open agent question, and its latest merge must have been refused for a conflict. Factory merges the current tip of the target branch into the run branch in the run's worktree, leaving the conflict markers, and the implementing agent resolves them, guided by your optional comment. If the fresh merge turns out clean, factory keeps it and starts a verify round instead. The round does not count against `review.maxFixRounds`.

The remaining words are joined with single spaces into the comment. If the only word after the run id is a lone `-`, the comment is read from standard input. The comment can be left out. Like `reply`, the command does not parse options. On success it prints one line and the run resumes. It exits 1, with the message factoryd returns, when factoryd is not running, the run does not exist, the run is not waiting after a conflict refusal, it has an open question, or a conflict fix is already starting for it.

```
$ factory resolve-conflicts 7 keep both handlers
started a merge conflict fix round for run 7 (round 3); the run resumes
```

From standard input:

```
$ echo "Keep both handlers" | factory resolve-conflicts 7 -
started a merge conflict fix round for run 7 (round 3); the run resumes
```

When the fresh merge is clean, the line reads `started a verify round for run 7 (round 3); the run resumes`. A missing or non-numeric run id prints the usage line and exits 1:

```
$ factory resolve-conflicts
usage: factory resolve-conflicts <run-id> [comment...]  (or `-` as the comment to read stdin)
```

## approve

```
factory approve <run-id> [--no-wait] [--wait-timeout <duration>]
```

Approves a run through factoryd. What approval means depends on the run's state:

- A run in awaiting-human (finished and waiting for your review): approves the merge and then waits, polling once a second, until the run leaves the merging state. It prints the merge commit on success. If the merge is refused (for example the merge-time tests fail or the base branch moved), it prints the reason, the git or test detail, the affected files and the test log path, and exits 1. The run goes back to awaiting you, and approving again retries.
- A run in awaiting-plan (plan written, waiting for you): approves the plan and returns at once with `approved the plan of run <id>; the run moves to implement`.

If the connection to factoryd drops while it waits for a merge (a daemon restart, say), the command keeps retrying for 60 seconds before it gives up.

| Option | Meaning |
| --- | --- |
| `--no-wait` | Return as soon as the merge has started, without waiting for the outcome. |
| `--wait-timeout <duration>` | How long to wait for the merge. Default 2h. On timeout it exits 1; the merge continues inside factoryd. |

Example (needs a run that is awaiting you):

```
$ factory approve 7
run 7 merged into main: merge commit 3f9c2ab
close commit 8d41e07
```

Returning early:

```
$ factory approve 7 --no-wait
approved run 7; it is merging
```

Without a live run, the refusals are:

```
$ factory approve 1
factoryd is not running (no factoryd.json); start it with `factory start`
```

With a daemon and no such run:

```
$ factory approve 1
run 1 does not exist
```

A missing or non-numeric run id prints the usage line and exits 1:

```
$ factory approve abc
usage: factory approve <run-id> [--no-wait] [--wait-timeout <duration>]
```

## resume

```
factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]
```

Resumes a task's blocked run from the step that blocked it, in the same worktree. By default it picks the task's only blocked run. It prints one line saying which run and step it resumed and the run's new state. It exits 1 when factoryd is not running, the task has no run, no blocked run, or several candidates.

| Option | Meaning |
| --- | --- |
| `--run N` | The run number (as in "run 2 of this task", not the global run id) to resume. Needed when the task has several blocked runs, and the only way to resume a run that is not blocked. |
| `--project slug` | Needed only when several projects have a task with the same id. |
| `--turns N` | Turn limit for the resumed step only. A positive whole number. |
| `--minutes N` | Time limit in minutes for the resumed step only. A positive number. |
| `--budget USD` | Dollars added to the run's budget. A positive number. |

Example (needs a blocked run):

```
$ factory resume TASK-12 --turns 120 --budget 5
resumed TASK-12 run 1 (run id 7) from the implement step with 120 turns, +$5 run budget; it is now implement
```

Without a blocked run, the refusals are:

```
$ factory resume TASK-1
factoryd is not running (no factoryd.json); start it with `factory start`
```

With a daemon and no run for the task:

```
$ factory resume TASK-1
no run found for TASK-1
```

A missing task id prints the usage line and exits 1:

```
$ factory resume
usage: factory resume <task-id> [--run <run-number>] [--project <slug>] [--turns N] [--minutes N] [--budget USD]
```

## projects

```
factory projects add <path>
factory projects list
factory projects remove <path>
```

Edits the `projects` list in `FACTORY_HOME/config.yml`. These work without a running factoryd. Comments and layout in the file are kept. The path is made absolute and symlinks are resolved, so on macOS `/tmp/x` is stored as `/private/tmp/x`.

- `add <path>` adds the path, or says it is already listed. The folder does not have to exist.
- `list` prints one path per line (nothing if there are none).
- `remove <path>` removes the path, or says it is not listed.

All three exit 0 in those cases. `add` and `remove` with no path print the usage text and exit 2, as does an unknown subcommand. Extra arguments after the path are ignored, and `list` ignores any arguments.

```
$ factory projects add /tmp/t984/proj
added /private/tmp/t984/proj
```

```
$ factory projects add /tmp/t984/proj
already listed: /private/tmp/t984/proj
```

```
$ factory projects list
/private/tmp/t984/proj
```

```
$ factory projects remove /tmp/t984/proj
removed /private/tmp/t984/proj
```

```
$ factory projects remove /tmp/t984/proj
not listed: /private/tmp/t984/proj
```

## worktrees prune

```
factory worktrees prune [--max-age <duration>]
```

Removes the git worktrees (and their branches) of runs that ended aborted or blocked at least the given time ago. Runs in any other state are never touched. Age counts from the run's last update. It prints one line per pruned worktree and a count. It works without a running factoryd.

| Option | Meaning |
| --- | --- |
| `--max-age <duration>` | Only prune worktrees older than this. Default 7d. |

```
$ factory worktrees prune
0 worktree(s) pruned
```

```
$ factory worktrees prune --max-age 2w
0 worktree(s) pruned
```

When a worktree is removed, each one gets a line first:

```
pruned /Users/you/.factory/worktrees/myproj/TASK-3-r1 (factory/TASK-3-r1, run 4)
1 worktree(s) pruned
```

An invalid duration exits 1:

```
$ factory worktrees prune --max-age 5x
--max-age: invalid duration "5x" (use e.g. 30m, 12h, 7d, 2w); run `factory help` for usage
```

`worktrees` with no subcommand prints the usage text and exits 2.

## help

```
factory help
factory
```

Prints the usage text on stderr and exits 0. Any unknown command prints the same text and exits 2. `start`, `restart`, `open`, `approve`, `resume` and `worktrees prune` reject an unknown option with exit 1 and a one-line error. `stop`, `reply` and `projects` do not check options (see their sections):

```
$ factory restart --bogus
Unknown option '--bogus'; run `factory help` for usage
```
