---
name: verify-factory
description: Launch a scratch factoryd (the factory daemon) from this checkout and drive it the way a user does, through its web app (board, task page, runs view, reply form, Abort and Retry), the `factory` CLI (start, stop, restart, open, reply, projects) and the HTTP API under /api. Use it to prove a change to packages/daemon, packages/core or packages/web works in the real app, or when a task asks for a live demonstration. Never touches the user's own factoryd on port 4747.
---

# Verify factory

Everything runs against a scratch instance: its own `FACTORY_HOME`, its own Backlog.md project, its own port. Read `features/README.md` for the per-feature recipes after the first run through Launch, Doctor and Drive.

Run every command from the repo root (the worktree you are verifying). Scripts live in `.claude/skills/verify-factory/scripts/`; `S` below stands for that folder:

```
S=.claude/skills/verify-factory/scripts
```

If your shell does not keep variables between commands, set `S` again in each command.

Node is managed by asdf; the scripts add `~/.asdf/shims` to PATH themselves. The browser driver needs the Python package `playwright` and a chromium build (`python3 -c "import playwright"` must succeed; the builds are in `~/Library/Caches/ms-playwright`). It does not use the workspace and adds no dependency to it.

## Launch

```
$S/launch.sh [--no-build] [--evidence-dir DIR]
```

What it does, in order:

1. Refuses when this checkout already has a recorded run (its state file, `/tmp/verify-factory/state/<checkout name>-<checksum>.env`, exists; run Cleanup first), when an exported `FACTORY_HOME` is `~/.factory`, or when the chosen port is 4747 or already listening. It never uses `FACTORY_HOME` from the environment: it creates `/tmp/verify-factory/runs/<id>/home` and exports that to every `factory` command itself. It never stops or restarts a factoryd it did not start.
2. Builds the checkout with `pnpm -r build` (skip with `--no-build` only when the build is current; Doctor checks the version). The build log goes to `/tmp/verify-factory/logs/<id>-build.log`.
3. Creates the scratch project `/tmp/verify-factory/runs/<id>/projects/vf-demo` with `seed-project.sh`: a git repo on `main`, `backlog init`, statuses To Do, Up Next, In Progress, Pending Review, Done, a `CLAUDE.md` (from `scripts/scratch-CLAUDE.md`) that tells the verify step the repo has no app and to check files with `cat`, `ls` and `git diff main...HEAD`, a `factory.yml` (implement model `claude-haiku-4-5`, review model `claude-haiku-4-5-20251001` so the two differ as the config check requires, `perRunUsd` 0.5, `perStepTurns` 30), and six seed tasks (TASK-1 to TASK-6, one per column, none assigned to `@factory`, so no agent run starts).
4. Takes a launch lock (so parallel launches cannot pick the same port; the lock records its holder pid and is broken automatically when that process is dead), then writes `home/config.yml` (`projects`, a free `webPort` from 4800 to 4999 that no other recorded run uses, the same two Haiku models and the same caps). Before starting the daemon it runs `factory projects list` against the scratch home and stops with the config errors if `config.yml` is invalid, because factoryd would otherwise fall back to port 4747. After start it checks that `factoryd.json` names the scratch port, and the ready wait stops early if the log says `config.yml is invalid`.
5. Starts `FACTORY_HOME=<home> node packages/daemon/dist/cli.js start --detach`.
6. Waits up to 60 s for ready, which means `GET /api/projects` answers 200 with the bearer token from `home/factoryd.json`, lists `vf-demo` as enabled, and reports its watcher as `running`. A process that answers is not enough.
7. Records, in this checkout's state file, `RUN_ID`, `ROOT`, `FACTORY_HOME`, `PROJECT`, `PORT`, `PID`, `EVIDENCE_DIR` in the state file. A failed launch copies the daemon logs to `<evidence>/launch-failure-logs/` and runs Cleanup itself.

To run the factory CLI by hand against the scratch home: `. "$($S/state-path.sh)"; FACTORY_HOME=$FACTORY_HOME node packages/daemon/dist/cli.js <command>`. Never run it without `FACTORY_HOME` pointing at the scratch home: with it unset the CLI talks to `~/.factory`, the user's instance.

Each checkout (each task worktree) has its own state file, named from the checkout directory and a checksum of its path, so verifications running in parallel in different worktrees do not collide and need no environment setup. Doctor, Drive, Cleanup and the seed scripts find the run through the same rule, from any subdirectory of the checkout. `$S/state-path.sh` prints the path; launch prints it too, with a `VERIFY_FACTORY_STATE=...` line to export when you run the scripts from another directory. Set `VERIFY_FACTORY_STATE` (and optionally `VERIFY_FACTORY_BASE`) only to run two scratch instances from one checkout. `scripts/test-isolation.sh` checks this rule and the port locking without starting a daemon.

## Doctor

```
$S/doctor.sh
```

Read-only. Run it first whenever anything looks off, and before every drive. It prints PASS or FAIL per check and exits 1 when any fails:

- `state`: the home is scratch and the port is not 4747.
- `pid`: the recorded pid is alive and `home/factoryd.json` names the same pid.
- `version`: the version in `factoryd.json` starts with `git rev-parse --short HEAD` of this checkout (a `-dirty` suffix is fine).
- `port`: the recorded port is listened on by that pid.
- `token`: `GET /api/projects` is 200 with the token and 401 without it.
- `web`: `packages/web/dist/index.html` exists and `GET /` answers 200.
- `watcher`: `vf-demo` is listed and its watcher is `running`.

A failing `version` means the build or the daemon is stale: Cleanup, then Launch without `--no-build`.

## Drive

Headless Playwright in its own Chromium process (`chromium.launch(headless=True)`); it never attaches to the user's Chrome and uses no debugging port. Do not use chrome-devtools MCP for this. The driver signs in the way a user does: it runs `factory open --print` with the scratch home and opens that URL (`/?token=...`), which sets the session cookie and lands on the board.

```
$S/drive.py journeys                       # list built-in journeys
$S/drive.py journey board                  # lanes, columns, sort, Needs you strip
$S/drive.py journey task-page
$S/drive.py journey runs
$S/drive.py journey project-pill           # after: $S/seed-agent-task.sh blocked   (no spend); pill gone from cards and task header, kept in Needs you and Runs
$S/drive.py journey signin-persistence     # restarts the scratch factoryd
$S/drive.py journey blocked-run            # after: $S/seed-agent-task.sh blocked   (no spend)
$S/drive.py journey agent-question         # after: $S/seed-agent-task.sh question  (agent spend)
$S/drive.py journey agent-question-cli
$S/drive.py journey plan-to-review         # after: $S/seed-agent-task.sh plain     (agent spend, no question)
$S/drive.py snap /p/vf-demo/t/TASK-5 task5 # sign in, open a path, save screenshot, ARIA snapshot and HTML
$S/drive.py snap /p/vf-demo/t/TASK-5 t5 --focus ".task-header"   # same, cropped to the changed area (repeat --focus for several)
$S/drive.py api /api/runs                  # authenticated API call; --method POST --json '{}' for writes
```

Each step saves a PNG and an ARIA snapshot, logs PASS or FAIL lines to `<journey>.log`, and exits 1 on the first failure.

Crop to the changed area. A reviewer should find the change at a glance, so a shot of a local change passes `focus` (one Playwright locator or a list; on `snap`, `--focus SELECTOR`, repeatable) to `Page.shot`. The PNG is then cropped to the union of the focus elements plus 16 px of padding, and the whole page is saved next to it as `<stem>-full.png`. Choose locators that cover the changed region and nothing else; a locator that is missing or hidden fails the shot instead of falling back to the full page. Keep a shot full-page (no focus) when the whole page is the subject, such as sign-in and persistence checks and the first baseline view of a page.

A crop cannot show a regression elsewhere on the page, so every shot (cropped or not) also logs page-wide health lines (`.error-banner` count, console errors, page errors, failed or 4xx/5xx requests) and fails on an unexpected `.error-banner`. Pass `allow_error_banner=True` (`snap --allow-error-banner`) when the banner is the expected result. The `-full.png` file and the ARIA snapshot (always the whole body) are the regression reference.

Stable handles taken from `packages/web/src` (there are no `data-testid` attributes; use these):

| What | Handle |
|---|---|
| App title | heading level 1 named `factory` |
| Navigation | links `Board`, `Runs`; project select labelled `Project` |
| Routes | `/` board, `/p/<slug>` one project's board, `/p/<slug>/t/<TASK-ID>` task page (`?run=<id>` a specific run, `?artifact=<path>` an evidence file), `/runs` runs view, `/?sort=priority` or `updated` |
| Board columns | `section.column` with `aria-label` equal to the status name (role listitem inside a role list `.lane`) |
| Cards | `li.card`, title `.card-title`, id link `a.task-id`, run chip `.card-run .chip` |
| Sort | select labelled `Sort` with options Backlog order, Priority, Recently updated |
| Needs you strip | region labelled `Needs you`, heading `Needs you (N)` |
| Task page | `nav[aria-label=Breadcrumb]`; `.task-header h2`; level 3 headings `Run`, `Evidence`, `Diff`, `Description`, `Steps`, `Questions`, `Decisions`; checkboxes named by the criterion text |
| Reply form | textarea labelled `Your reply`, button `Send`, confirmation role `status` containing `Reply sent` |
| Blocked run | group labelled `Blocked run actions`, text `Blocked because`, buttons `Abort` and `Retry` |
| Evidence and diff | region labelled `Evidence`, region labelled `Diff`, `details.diff-file`, `.diff-line-add` and `.diff-line-del` |
| Runs table | `table.runs`, columns Project, Task, State, Step, Elapsed, Cost |
| Errors | `.error-banner` (role alert) at the top of the app |

To write a new journey, import the helpers from `drive.py` (`Run`, `Page`, `with_browser`) or copy a journey function into the file and register it in `JOURNEYS`. Where a handle is missing, say so in the feature file's Gotchas; do not add `data-testid` attributes or Playwright to the workspace without asking.

## Evidence

Proof standards:

- Exercise the real user path: the browser, the `factory` CLI or the HTTP API with the token. Do not write to `state.db`, call engine functions, or edit task files to fake a state the user could not reach.
- Capture the action and the resulting state, not only the final screen: a screenshot before and after (cropped to the changed area, with its `-full.png` companion), the ARIA snapshot, and the API response that backs it. The evidence page features the cropped image and lists the full-page file as the regression reference.
- Check the side effects next to the screen: Backlog task files (`<project>/backlog/tasks/*.md`), store rows (`sqlite3 -readonly <home>/state.db "select id, task_id, state from runs"`; tables are `runs`, `steps`, `questions`, `decisions`, `events`, `evidence_results`, `statements`, `task_snapshots`), and git refs (`git -C <project> branch --list 'factory/*'`, `git -C <project> worktree list`).
- A dry run or a seeded state proves only what you observed it do. Say which entry point you used; do not report a skipped entry point as covered by another.
- If a journey's precondition is missing (for example no agent run available), report the failure and the missing precondition. Do not weaken the journey.

Where artifacts go: the evidence folder. By default `/tmp/verify-factory/evidence/<run id>`, printed by Launch and stored as `EVIDENCE_DIR` in the state file. Choose another with `launch.sh --evidence-dir DIR` or `drive.py --evidence-dir DIR ...`. The folder must be outside the scratch root; both scripts refuse otherwise. Cleanup never deletes it. Copy what you need into the task's own evidence folder before you finish.

## Cleanup

```
$S/cleanup.sh
```

Run it after every verification, and after every failed attempt. It reads the state file and:

1. Checks that the recorded pid is alive and that `home/factoryd.json` names that same pid. If another pid is running, it leaves that process alone and exits 1.
2. Runs `factory stop` with the scratch `FACTORY_HOME`. Only if that fails does it send SIGTERM to that one pid. It never kills by process name.
3. Removes the scratch root (home, project, worktrees under `home/worktrees`) and the state file.
4. Leaves the evidence folder in place.

Confirm afterwards: `lsof -nP -iTCP:<port> -sTCP:LISTEN` prints nothing, the root `/tmp/verify-factory/runs/<id>` is gone, and `ls <evidence dir>` still lists your files. The user's factoryd must be unchanged: check it with `lsof -nP -iTCP:4747 -sTCP:LISTEN -t` (same pid as before). Do not print `~/.factory/factoryd.json`; it holds the user's API token.

## Restart demos

`factory restart` waits for running work for up to 30 minutes by default. In a demo use `factory restart --now`, or give an explicit short `--wait-timeout` (for example `--wait-timeout 30s`); `lib.sh` adds `--wait-timeout 30s` to a bare `restart` it runs. A restart that outlives the 2 minute Bash timeout is moved to the background by Claude Code and can hold the session open after you have finished. Do not leave anything running in the background when you return your final answer. `cleanup.sh` stops every `factory restart` process started for the scratch home as well as the scratch factoryd.

## Helpers

| Script | Invocation | Purpose |
|---|---|---|
| `launch.sh` | `$S/launch.sh [--no-build] [--evidence-dir DIR]` | Build, create scratch home and project, start, wait for ready |
| `doctor.sh` | `$S/doctor.sh` | Read-only health check, exit 1 on any failure |
| `drive.py` | `$S/drive.py journey NAME`, `snap PATH NAME`, `api PATH` | Headless Playwright journeys, snapshots, API calls |
| `seed-agent-task.sh` | `$S/seed-agent-task.sh question\|blocked\|plain` | Create a task that starts an agent run (`question` spends about $0.2, `plain` about $0.2, `blocked` is free) |
| `screenshots.sh` | `$S/screenshots.sh [--no-build]` | Regenerate `docs/images/` from the recorded fixture in a scratch factoryd (free); see `docs/screenshots.md` |
| `record-fixture.sh` | `$S/record-fixture.sh` | Record `fixtures/docs/` from real Haiku runs (about $0.5 to $0.8); rarely needed |
| `cleanup.sh` | `$S/cleanup.sh` | Stop our factoryd and any pending `factory restart`, remove scratch state, keep evidence |
| `state-path.sh` | `$S/state-path.sh` | Print this checkout's state file path (`. "$($S/state-path.sh)"` loads the run) |
| `test-isolation.sh` | `$S/test-isolation.sh` | No-cost regression test: per-checkout state files, parallel port picks |
| `seed-project.sh` | `$S/seed-project.sh <new dir>` | Called by launch; creates the scratch Backlog project |
| `lib.sh` | sourced by the others | Constants (ports, timeouts, models, caps) and guards |

Every script prints its usage with `--help`. Constants (port range, timeouts, model, caps, default evidence location) are at the top of `lib.sh` and `drive.py`.

## Plan approval

Every scratch run first parks at `awaiting-plan` (a `Plan to approve` chip on the board card and in the Needs you strip) and waits for the operator. Nothing moves until someone approves.

- CLI: `. "$($S/state-path.sh)"; FACTORY_HOME=$FACTORY_HOME node packages/daemon/dist/cli.js approve <run-id>`. On an awaiting-plan run it approves the plan and returns at once. On a run in any other state it prints a one-line error and exits 1.
- Web app: open the task page (`/p/vf-demo/t/<TASK-ID>`), then in the `Plan actions` group choose `Approve plan`, then `Confirm approve plan` (the control has a confirm step and a `Cancel`). The group also has `Send back` and `Abort`.
- API: `POST /api/runs/<id>/approve-plan`.

After approval the run goes implement, verify, review, then `awaiting-human` (a `Ready for review` chip). The merge needs a second approval: `factory approve <run-id>` or the `Approve` button. Leave it unapproved unless the check needs the merge.

`drive.py journey plan-to-review` does the whole path with a screenshot per stage (see `features/plan-approval.md`).

## Agent runs and cost

A run starts when a task is in `Up Next` and assigned to `@factory`, and then waits at `awaiting-plan` until you approve the plan (see Plan approval). The scratch project uses `claude-haiku-4-5` for implement (plan and verify follow it) and `claude-haiku-4-5-20251001` for review, `perRunUsd: 0.5` and `perStepTurns: 30` (Haiku hit 12 turns on 3 of 5 earlier runs). Seen on this repo: with the plan approved, the `question` task reaches awaiting-human after about 30 s and $0.09; after the reply the run continues through implement and verify and had cost about $0.21 when it was torn down mid-verify. The `plain` task (write `hello.txt`) goes from plan approval to awaiting-human in about 90 s for about $0.22. The cap stops a run at $0.50. The `blocked` task costs nothing because worktree setup fails before any agent starts. Tear the instance down as soon as the proof is captured to stop spend.

This spend is approved in advance. Factory's plan and verify prompts state the project's `verify.liveCheckUsd` allowance (default $2 per verify session). One agent journey here costs at most $0.50 because of the scratch cap, so the default covers four. Do not skip an agent journey, or make it depend on approval, because it costs money. If a check would cost more than the allowance, ask the operator first.

## Unverified here

The skill was proved on macOS with asdf Node and Python Playwright. A fresh machine needs `pnpm install`, the `backlog` CLI on PATH, `sqlite3`, `lsof`, `curl`, and `pip install playwright` plus `playwright install chromium`.
