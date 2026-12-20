# Plan approval and the run to review

A run does not implement anything until the operator approves its plan. The run parks at `awaiting-plan`, the board shows a `Plan to approve` chip, and the operator approves in the task page, with `factory approve` or over the API. After approval the run goes through implement, verify and review to `awaiting-human`, shown as `Ready for review`.

## Sub-features

- `plan-chip` the board card and the `Needs you` strip show `Plan to approve` for an awaiting-plan run (no merge `Approve` button yet).
- `plan-web-approve` in the group `Plan actions` on the task page, `Approve plan` then `Confirm approve plan`; the status `Plan approved. The run moves on to implement.` appears. `Cancel` backs out of the confirm step.
- `plan-send-back-abort` `Send back` (with feedback text) returns the plan to the planner; `Abort` ends the run.
- `plan-cli-approve` `factory approve <run-id>` on an awaiting-plan run prints `approved the plan of run N; the run moves to implement` and returns at once. On any other state it prints a one-line error (for example `run 2 is implement, not awaiting-human`) and exits 1; an unknown id prints `run N does not exist`.
- `plan-api-approve` `POST /api/runs/<id>/approve-plan`; the web controls call it.
- `plan-to-review` after approval the run state goes implement, verify, review, awaiting-human; the steps table shows verify as `done`, not blocked.
- `plan-criteria` the plan review has an `Acceptance criteria changes` section: removed criteria struck through with their number, added ones, or `The plan proposes no changes to the acceptance criteria.`. Amended criteria show the old text struck through and the new text beside it; changes that did not match the task are listed as left out with the reason. The task keeps its criteria while the plan waits (`backlog task view <id> --plain`) and gets the changes after `Approve plan`, committed on main (`git log -1` in the scratch project shows `factory: update acceptance criteria of <id>`); `Send back` and `Abort` leave them alone. Seed `$S/seed-agent-task.sh no-criteria` (a description and no criteria) to see the plan propose some; `plain` has good criteria and should show the no-changes line. A run whose plan proposes nothing on `no-criteria` is a prompt failure, not a pass. `drive.py api /api/runs/<id>` shows `plan.criteriaChanges`.
- `plan-scenarios` the plan review has a `Scenarios` block (each scenario with its one-line spec and numbered steps) and an `Expected methods` block (`AC n` or `DoD n` with a method chip) after the verification plan. `drive.py api /api/runs/<id>` shows `plan.scenarios` and `plan.expectedMethods`; after `Approve plan` the `statements` table in state.db has one `should` row per scenario step (data holds `planStepId`), and the evidence page's Walkthrough has one row per plan step in plan order. A run whose plan was stored before the lists existed shows the markdown only.
- `plan-verify-guidance` the seeded `CLAUDE.md` gives verify its way to check the work, so verify does not block with "the repo gives verify no documented way to drive the real app".

## How to get to it (user POV)

- Choose the task in the `Needs you` strip, open its task page and use `Plan actions`.
- From a terminal: `factory approve <run-id>`.

## Driving it with Playwright

Preconditions: a fresh Launch and Claude Code credentials. Create the run: `$S/seed-agent-task.sh plain` (`Write hello.txt` in Up Next for `@factory`, two acceptance criteria, no question to the operator). Then `$S/drive.py journey plan-to-review`.

The journey waits for `awaiting-plan`, checks the Needs you strip says `Plan to approve`, shoots the board and the task page, clicks `Approve plan` and `Confirm approve plan`, then polls `GET /api/runs/<id>` once a second and shoots the Run section the first time the state is implement, verify, review and awaiting-human. It fails if the run reaches `blocked` or `aborted`. Then it checks the board shows `Ready for review`. Each shot is cropped and has a `-full.png` companion.

- **CLI approval.** Seed a second plain task, wait for `select state from runs where id=2` to read `awaiting-plan`, run `factory approve 2` with the scratch `FACTORY_HOME`, and run it again right after for the negative check.
- **Side effects.** `sqlite3 -readonly "$FACTORY_HOME/state.db" "select id, state from runs; select role, state from steps"` (verify is `done`), `drive.py api /api/runs/<id>`.
- Do not approve the merge unless the check needs it; the run stays in `awaiting-human`.

## Gotchas

- This spends agent money (about $0.22 per run with Haiku, scratch cap $0.50) and needs working Claude Code auth.
- The turn cap is tracked in TASK-66: if Haiku hits `perStepTurns` the run blocks. Report that as the missing precondition; do not weaken the journey. One retry is fine.
- A stage shorter than the one-second poll is not photographed; the journey only requires awaiting-human to be seen.
- The Run section has no `data-testid`; the journey crops to the first `section.task-section`.
- `factory approve` on an awaiting-human run approves the merge, not the plan. Check the state first.
- A second run for the same project parked at `awaiting-plan` while the first sat in `awaiting-human`, so the CLI check does not need a fresh Launch.
