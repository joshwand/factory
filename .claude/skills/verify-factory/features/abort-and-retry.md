# Abort, Retry and Resume on a blocked run

A run whose step cannot continue (a failing worktree setup, a budget cap, a failed step) goes to `blocked` and shows its reason with three buttons: Abort ends the run, Retry starts a fresh run of the same task, Resume continues the same run from the step that blocked, in its worktree and branch.

## Sub-features

- `blocked-reason` the `Blocked because:` line inside the group `Blocked run actions` with the run's outcome text.
- `blocked-retry` `Retry` creates a new run for the task (run number + 1); the old run becomes aborted.
- `blocked-abort` `Abort` ends the run; the group disappears and the run state is `aborted`.
- `blocked-resume` `Resume` (with the optional `Higher limits for the resumed step` fields Turns, Minutes, Add to run budget) puts the same run back on the step that blocked; a `Resume` column in the step table shows `resumed by web: ...` on the step it started and a `Resumed by ...` line under the run facts shows where the run is now. The CLI form is `factory resume <task-id> [--run N] [--turns N] [--minutes N] [--budget USD]` with the scratch `FACTORY_HOME`.
- `blocked-needs-you` a blocked run appears in the board's Needs you strip.
- `blocked-api` `POST /api/runs/<id>/abort`, `/retry` and `/resume` (optional JSON body `{turns, minutes, budgetUsd}`) behind the buttons.

## How to get to it (user POV)

- Board, Needs you strip, choose the blocked task, then use the buttons in the `Run` section of its task page.
- Runs view, choose the task id of a row in state `blocked`.

## Driving it with Playwright

Preconditions: a fresh Launch and a blocked run. Create one for free: `$S/seed-agent-task.sh blocked`. It appends a failing `worktree.setup` (`echo setup-failing-on-purpose >&2; exit 3`) to the scratch `factory.yml`, commits it, and creates `Setup that fails` in Up Next for `@factory`. No agent step starts, so the cost is $0.00. The run blocks about 15 s later with outcome `setup command ... exited with code 3`.

- **Journey.** `$S/drive.py journey blocked-run`. It waits for a run in `blocked`, opens its task page, requires the group `Blocked run actions` with text `Blocked because`, clicks `Retry`, requires a new run id for the same task, requires run 1 to be `aborted` in the API, waits for the new run to block again, clicks `Abort`, waits for the group to detach and requires the new run to be `aborted` via `GET /api/runs/<id>`.
- **Evidence.** `blocked-01-blocked-open.png`, `blocked-02-blocked-after-retry.png`, `blocked-03-blocked-aborted.png` with matching `.aria.txt`, and the JSON bodies `blocked-run-1-after-retry.json`, `blocked-run-2-after-abort.json`.
- **Side effects.** `sqlite3 -readonly "$FACTORY_HOME/state.db" "select id, task_id, state from runs"` shows run 1 and run 2 aborted; `git -C "$PROJECT" branch --list 'factory/*'` and `git -C "$PROJECT" worktree list` show what the aborted runs left behind (worktrees stay until `factory worktrees prune --max-age 0s` with the scratch home, or Cleanup).

## Gotchas

- Resume on the failing-setup run reruns `prepare` in the same worktree and blocks again with the same reason at $0.00: that shows the same run id, a second `prepare` step row carrying the resume, and the `Resumed by` line. Resume needs an agent step that stopped on a limit to show the session being resumed; that run spends agent money.

- Retry on a still-failing setup blocks again; that is the expected result here, not a defect. To see Retry succeed, remove the failing `worktree.setup` from the scratch `factory.yml` and commit it before clicking Retry (that run then spends agent money).
- The first run's outcome text names a path under the factory home (`runs/1/prepare/01-setup.log`); read that file to see the setup output.
- Abort and Retry only render for blocked runs; a run in any other state shows no `Blocked run actions` group.
- Abort and Retry are disabled and read `Working...` while a request is in flight; do not click twice.
- Do not run this recipe on the same Launch as `agent-question-reply.md`: the failing setup stays in `factory.yml` and every later run blocks.
