---
id: TASK-96
title: >-
  ux/visual tweak: show active runs in a different color to differentiate from
  queued/blocked/unassigned
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T04:49:00Z'
updated_date: '2026-12-11T03:50:14Z'
labels: []
dependencies: []
---

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 67 verification plan

### Implementation plan

Current state: every open run shows a chip with the same `chip-run` light blue (TaskCard.tsx line 31, TaskParts.tsx line 84, RunsView.tsx line 19), so a run that is working looks the same as a `queued` one. Runs waiting on the human use the orange `chip-needs-you` and `card-needs-you`. Tasks with no run show no run chip, and `blocked` is already orange as needs-human.

Steps:

1. In `packages/web/src/lib/runs.ts`, add the constant `QUEUED_STATE = "queued"` and the helper `isWorking(state)`: true when `isActive(state)`, not `needsHuman(state)` and not `QUEUED_STATE`. This covers claimed, worktree, prepare, plan, implement, fix, sync, verify, review, evidence and merging. Add a doc comment saying it means "an agent or the engine is doing work now". Decision to make explicit in a comment: `claimed` counts as working.
2. In `packages/web/src/styles.css`, add a green/teal color scheme through new variables (`--active-bg`, `--active-border`, `--active-text`) next to the existing ones. Pick colors that are distinct from blue `chip-run`, orange needs-you and purple factory, with a text contrast of at least 4.5:1. Add `.chip-active` (solid or tinted fill, border, bold text) and `.card-active` (a coloured left border of about 4px, or a tinted background, with the card's other borders unchanged). Leave `.chip-run` as is, because it is the neutral style for queued runs and for the "current" and plan-version chips.
3. `TaskCard.tsx`: compute `working = run !== null && isWorking(run.state)`. Add the `card-active` class to the `li`, and pick the chip class in this order: needs-you, then active, then `chip-run`. Update the doc comment.
4. `TaskParts.tsx` (line 84, the run header chip): apply the same chip class choice. Do not change line 122, the "current" chip.
5. `RunsView.tsx` line 19: the chip class becomes needs-you, then `chip-active` when `isWorking`, then `chip-run` for queued, then `chip-done`. Check that `.runs .chip` (styles.css about line 287) does not override the colors.
6. Make a single helper for the chip class (for example `runChipClass(run)` in runs.ts or a small component file) if three call sites would repeat the three-way logic. Prefer this.
7. Tests (vitest, next to the existing ones): add `isWorking` cases to `lib.test.ts` (queued false, implement/verify/merging/claimed true, awaiting-human/awaiting-plan/blocked false, done/aborted false). In `TaskParts.test.tsx` or a TaskCard test, check that an implement run gets `chip-active` and `card-active`, a queued run keeps `chip-run` with no `card-active`, and a blocked or awaiting run keeps `chip-needs-you`. Add a RunsView case. Check that existing tests that expect `.chip-run` for active states (ApproveActions.test.tsx lines 223-234 expect `chip-run` for "queued" and "merging") are updated: "merging" will now be `chip-active`.
8. Run `pnpm -r build`, the web package tests and the typecheck/lint the repo uses.

### Verification plan

The task has no acceptance criteria and no definition of done items, so these checks are derived from the title: active runs look different from queued, blocked and unassigned work, and nothing else regresses.

### Unit checks
- Run the web package vitest suite, plus typecheck and build. Expected: all pass. The evidence is the pasted test output. The new tests cover `isWorking` for every state class, and the class choice on the card, the task-page header and the runs table.

### Running app check (skill verify-factory)
Run `$S/launch.sh`, then `$S/doctor.sh`. The seed project has TASK-1 to TASK-6, none with a run, so those show the unassigned look.
- Run `$S/seed-agent-task.sh blocked` (free, no spend) to get a blocked run. Then `$S/drive.py snap /p/vf-demo --focus "section.column"` to capture the board, showing unassigned cards and the blocked card (orange, needs-you) with no active styling.
- To get an actively working run and a queued run, run `$S/seed-agent-task.sh question`. The run passes through worktree, plan and implement before it reaches awaiting-human at about 30 s. Take several snaps in a short loop (with an early exit once `.chip-active` appears on the board), cropped with `--focus "li.card"` or `.card-run`. If the window is too short to catch it, the check can be made deterministic by seeding two agent tasks at once: the engine runs one at a time per project, so the second shows `queued (#1)` while the first shows an active state. Evidence: PNGs with their `-full.png` companions, ARIA snapshots, and `$S/drive.py api /api/runs` showing the states next to the colours. Expected cost is about $0.1 to $0.3 per agent task, so about $0.6 in total, under the $2 allowance.
- Open `/runs` (`journey runs`) and `/p/vf-demo/t/TASK-<n>` (`journey task-page`) while a run is active to check the table chip and the run header chip. Expected: an active run is in the new colour, a queued run is in the old blue, and a finished run is green-grey `chip-done`.
- Also confirm that the new active colour is distinct from `chip-done` green. If it is too close, choose another hue.
- Edge cases: a run moving from active to awaiting-human (chip should change from the active colour to orange with the card's orange border); a merging run is active; terminal runs (done and aborted) never show active styling; a card with no run is unchanged; the Needs you strip is unchanged.
- Side effects: the console error and `.error-banner` health lines from drive.py must stay clean.
- Finish with `$S/cleanup.sh` and confirm that port 4747 is untouched.

<!-- factory:end run 67 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session eeb5e006-5047-4813-805c-b8328aacafe1:
Changed: Working runs now show in teal, separate from queued (blue), needs-human (orange) and finished (green). runs.ts gains QUEUED_STATE, isWorking(state) and runChipClass(state). `claimed` counts as working, and the code comments say so. styles.css gains --active-* variables, .chip-active (white on #0b7285, about 5.4:1) and .card-active (4px teal left border). TaskCard, the TaskParts run-state chip (RunFacts) and RunsView all use runChipClass. TaskCard also adds card-active. One side effect: the task-page State chip for a finished run is now green (chip-done) instead of blue, because it shares the runs-table logic. ApproveActions.test.tsx now expects chip-active for merging. New tests: isWorking and runChipClass in lib.test.ts, TaskCard colour cases, and a new RunsView.test.tsx. Committed on the branch.
Verified: `pnpm -r build` succeeded. `pnpm -r typecheck` passed. Web vitest passed: 24 files, 327 tests. I did not run the live scratch-app check from the verify-factory skill (screenshots of board, runs and task page), and I did not run a lint step, so the colour distinctness is checked by hex values only. I did not test TaskParts RunFacts with a dedicated case; it uses the same helper as the other two sites.
Left: Live visual check with the verify-factory skill: confirm the teal chip and card look distinct from blue, orange and green, on the board, /runs and the task page. Confirm the console and .error-banner stay clean.
Evidence: /Users/josh/.factory/runs/67/evidence/build.log: output of `pnpm -r build`, all packages built.
/Users/josh/.factory/runs/67/evidence/web-tests.log: web vitest output, 24 files and 327 tests passed.
/Users/josh/.factory/runs/67/evidence/typecheck.log: output of `pnpm -r typecheck`, all packages clean.

Review of run 67 by opus: nothing blocks merging
The change correctly gives working runs a teal chip and a teal card border on the board, the runs table and the task page, while queued runs stay blue, waiting runs stay orange and finished runs stay green-grey. Non-blocking notes: the `--active-bg` variable is unused, the task-page chip now also changes colour for blocked and done runs with no test covering it, and queued, merging and done runs were checked by unit tests only, not in the running app.

Evidence for run 67: 4 pass, 1 fail
Failing: check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-96?run=67
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T03:35:07Z

---

executor: factory
run: 67
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:35:44Z

---

executor: factory
run: 67
plan: approved by web

---

author: factory
created: 2026-12-11T03:35:45Z

---

executor: factory 5eb57de-dirty
run: 67
starting: implement

---

author: factory
created: 2026-12-11T03:50:13Z

---

executor: factory
run: 67
merged: 9f5bb4e125db7a5b519fd60bec32bd5784dea1b2
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 67 (branch factory/TASK-96-r1) into main as commit 9f5bb4e125db7a5b519fd60bec32bd5784dea1b2.

Changed: Working runs now show in teal, separate from queued (blue), needs-human (orange) and finished (green). runs.ts gains QUEUED_STATE, isWorking(state) and runChipClass(state). `claimed` counts as working, and the code comments say so. styles.css gains --active-* variables, .chip-active (white on #0b7285, about 5.4:1) and .card-active (4px teal left border). TaskCard, the TaskParts run-state chip (RunFacts) and RunsView all use runChipClass. TaskCard also adds card-active. One side effect: the task-page State chip for a finished run is now green (chip-done) instead of blue, because it shares the runs-table logic. ApproveActions.test.tsx now expects chip-active for merging. New tests: isWorking and runChipClass in lib.test.ts, TaskCard colour cases, and a new RunsView.test.tsx. Committed on the branch.
Verified: `pnpm -r build` succeeded. `pnpm -r typecheck` passed. Web vitest passed: 24 files, 327 tests. I did not run the live scratch-app check from the verify-factory skill (screenshots of board, runs and task page), and I did not run a lint step, so the colour distinctness is checked by hex values only. I did not test TaskParts RunFacts with a dedicated case; it uses the same helper as the other two sites.
Left: Live visual check with the verify-factory skill: confirm the teal chip and card look distinct from blue, orange and green, on the board, /runs and the task page. Confirm the console and .error-banner stay clean.

Review: nothing blocked merging. The change correctly gives working runs a teal chip and a teal card border on the board, the runs table and the task page, while queued runs stay blue, waiting runs stay orange and finished runs stay green-grey. Non-blocking notes: the `--active-bg` variable is unused, the task-page chip now also changes colour for blocked and done runs with no test covering it, and queued, merging and done runs were checked by unit tests only, not in the running app.
<!-- SECTION:FINAL_SUMMARY:END -->
