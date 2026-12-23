# Task page

The task page shows one task: header with breadcrumbs, id, title and status, the run summary, any open question, the evidence panel, the diff of the run's branch, Backlog's description and checklists, the step timeline and decisions.

## Sub-features

- `task-header` breadcrumbs (`nav[aria-label=Breadcrumb]`: `Board` link, project link, task id as the current item), id, title, status chip, a purple `.chip-factory` `@factory` chip when `@factory` is among the assignees, a hold warning when the task is held.
- `task-run-summary` the `Run` section: run number, state chip, outcome, branch, run time, cost, and a list of earlier runs when there is more than one.
- `task-evidence` the `Evidence` section: the run's evidence markdown rendered, and an `Evidence files` list; `?artifact=<path>` opens one file.
- `task-diff` the `Diff` section: a file list with status, +/- counts and a collapsible hunk table per file.
- `task-detail` `Description`, `Acceptance criteria` and `Definition of done` read live from Backlog; criteria are read-only checkboxes named by their text.
- `task-steps` the `Steps` table (role, state, model, session, duration, turns, cost) and `Decisions`.

## How to get to it (user POV)

- Choose a card's id link (`a.task-id`) on the board.
- Choose the id link in the Needs you strip or in a Runs view row.
- Open `/p/<slug>/t/<TASK-ID>` directly; add `?run=<id>` for an earlier run.

## Driving it with Playwright

Preconditions: baseline state for `task-header`, `task-detail` and the empty states; a finished-or-waiting agent run for the rest.

- **Open from the board.** `$S/drive.py journey task-page` clicks `a.task-id` with text `TASK-5`. URL `/p/vf-demo/t/TASK-5`; the `.task-header h2` contains `TASK-5`, `Seed: waiting for review`, `vf-demo` and `Pending Review`.
- **Empty run state.** The `Run` heading is followed by `No runs yet.`; there is no `Evidence` or `Diff` section.
- **Task detail.** Heading `Description` with the seed text, checkboxes named `First criterion` and `Second criterion`. The journey already cross-checks `GET /api/projects/vf-demo/tasks/TASK-5` and saves it as `task-page-api-task.json`; call `$S/drive.py api /api/projects/vf-demo/tasks/TASK-5` by hand only to look at the body.
- **Run summary, evidence, diff and steps (needs a run with a change).** Create one: `. "$($S/state-path.sh)"; (cd "$PROJECT" && backlog task create "Write hello" -s "Up Next" -a "@factory" -d "Create hello.txt containing the word hello. Change nothing else." && git add -A && git commit -qm "task for agent")`. With `claude-haiku-4-5`, `perRunUsd` 0.5 and `perStepTurns` 12 the run reaches implement, review and verify; expect $0.2 to $0.5 and 2 to 4 minutes. When the run is no longer queued, `$S/drive.py snap /p/vf-demo/t/TASK-7 task7-run` and check: `Run` section shows a state chip, branch `factory/TASK-7-r1` and a cost; region `Evidence` lists files; region `Diff` shows `hello.txt` with `.diff-line-add` lines; `Steps` lists claim, worktree, prepare, implement.
- **Side effects.** `git -C "$PROJECT" branch --list 'factory/*'` shows the branch; `sqlite3 -readonly "$FACTORY_HOME/state.db" "select id, task_id, state from runs"` matches the Run section; `GET /api/runs/<id>/diff` lists the same files as the Diff section.

## Gotchas

- Task ids are assigned by Backlog in order. After the six seeds the next task is TASK-7; read the real id from the board instead of assuming it.
- The header title appears after the task loads; wait for the `Description` heading before asserting the title.
- Evidence, Diff and Steps need an agent run and spend money. The run-dependent sub-features (`task-run-summary`, `task-evidence`, `task-diff`, `task-steps`) were not exercised in the proof of this skill with a change-producing run; the question run in `agent-question-reply.md` does show `Run`, an `Evidence files` list, `Diff` ("This run has no changes.") and `Steps`.
- The Diff section says `This run has no changes.` for a run that asked a question before writing anything; that is correct, not a failure.
- Transcript links in Steps point at Claude Code's projects folder under the user's home and are read-only; do not click through during verification.
- The `Assign to factory` button sits in the header under the title, always visible, for a task that is not Done, not @factory and has no open run. It disappears after a click and the @factory chip appears without a reload; the click starts a run (agent spend).
