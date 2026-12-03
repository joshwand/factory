---
id: TASK-48
title: 'ux: move diff to bottom of task page'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-01T22:12:00Z'
updated_date: '2026-12-03T05:50:12Z'
labels: []
dependencies: []
ordinal: 1000
---

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 12 verification plan

### Verification plan for TASK-48 (move the diff to the bottom of the task page)

The task has no acceptance criteria written. I took the goal as: the Diff section renders last on the task page, after Decisions, with its content and behaviour unchanged.

#### Checks
- Add a test that renders TaskPage and checks the order of the section headings: Diff comes after Steps and Decisions and is last. Evidence: vitest output.
- Run the full web package tests and typecheck. Evidence: test and typecheck logs.
- Change from the saved plan: the headless Playwright screenshot was planned but not taken.

#### Edge cases
- No run yet: the Diff section must not render, and nothing else changes.
- Artifact view (route.artifact set): the Evidence/Artifact section stays in place and Diff is still last.
- Run still loading: the Diff section still renders with its own loading line at the bottom.

#### Regression checks
- Evidence panel, task detail, steps, questions and decisions keep their prior relative order.
- The reply form and the reloadKey-driven diff reload still work (existing TaskPage.reply and evidenceDiff tests).

<!-- factory:end run 12 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 994a2de8-ecaf-4ba9-a769-6ee5ec0314c3:
Changed: In packages/web/src/components/TaskPage.tsx, the Diff section now renders last on the task page, after Decisions. Before, it sat between Evidence and the task detail. I updated the doc comment on TaskPage to match. I added one test to TaskPage.reply.test.tsx that checks Diff is the last section heading and comes after Steps and Decisions. The change is committed as b9e0109.
Verified: The web package's full vitest suite passed: 12 files, 169 tests, including the new ordering test. `tsc -p tsconfig.json` ran with no errors and an empty log. The existing evidence/diff tests and reply tests still pass. The new test checks the Diff section is last, though not the behaviour with no run, the artifact route or a loading run.
Left: I did not take the headless Playwright screenshot the plan called for, so there is no visual check. The task has no written acceptance criteria. I read the goal as "Diff goes at the bottom of the page". I did not check the no-run, artifact-route or loading-run edge cases by hand. The change only moves a block, so they should be unaffected.
Evidence: /Users/josh/.factory/runs/12/evidence/verification-plan.md - the plan saved before any edit
/Users/josh/.factory/runs/12/evidence/web-tests.log - web vitest run, 12 files and 169 tests passing
/Users/josh/.factory/runs/12/evidence/web-typecheck.log - tsc output, empty because there were no errors
Plan file: saved before the first commit

Evidence for run 12: 3 pass, 1 fail
Failing: check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-48?run=12
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-02T07:59:16Z

---

executor: factory c2cebde-dirty
run: 12
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Diff section now renders last on the task page, after Decisions, with a test checking the heading order. Reviewed by Josh; merged as 5d5d954. pnpm -r test after merging to main: web 185 passed; core 477 passed | 3 skipped; daemon 165 passed. pnpm -r typecheck clean.
<!-- SECTION:FINAL_SUMMARY:END -->
