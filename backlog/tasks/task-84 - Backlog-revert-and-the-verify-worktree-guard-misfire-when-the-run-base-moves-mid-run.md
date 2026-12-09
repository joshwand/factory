---
id: TASK-84
title: >-
  Backlog revert and the verify worktree guard misfire when the run base moves
  mid-run
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T18:58:43Z'
updated_date: '2026-12-09T19:56:44Z'
labels:
  - engine
  - git
dependencies: []
ordinal: 84000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Run 40 (TASK-20 run 1) was blocked at review with "verify changed the worktree" even though the verify agent changed nothing. On resume after a question, the implement agent ran `git merge main` in the worktree (fast-forward 902bef6 to f0ce31f). At the end of implement, `revertBacklogEdits` in packages/core/src/engine/engine.ts compared the backlog folder against `run.baseSha`, still the old base 902bef6, and reverted 18 backlog files that came from main (commit 97eab43, which set TASK-31 back to To Do). The sync step then moved the base to f0ce31f. At the end of verify, `revertBacklogEdits` ran again against the new base and restored the same 18 files (commit 2beb3c8). The review step worktree guard compared the tree before verify with the tree after it, counted the factory own revert commit as a verify change, and blocked the run. Events 1468, 1472, 1473 and 1476 in ~/.factory/state.db show the sequence.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Backlog changes that arrive by merging the base branch (by the agent or by the sync step) are not reverted as agent edits
- [x] #2 Commits the factory makes itself, such as backlog revert commits, do not trigger the verify worktree guard
- [x] #3 A real backlog edit by an agent is still reverted and commented on, and a real worktree change by verify still blocks the run
- [x] #4 A test reproduces the run 40 sequence: agent merges an advanced base mid-implement, then sync, verify and review, and the run reaches review without blocking
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 46 verification plan

### Approach
- Compare the backlog revert against the merge base of HEAD and the run's target branch, falling back to run.baseSha.
- Move the verify baseline to the new HEAD when the only HEAD movement is a factory revert commit and verify changed nothing.

### Acceptance criteria
1. Merged-in backlog changes are kept: an engine test where the agent runs `git merge main` mid-implement. Evidence: test output.
2. Factory commits do not trigger the guard: covered by the baseline adoption plus the run 40 reproduction. No dedicated test (a change from the original plan, which called for one; see "left").
3. A real agent backlog edit is still reverted and commented on (new engine test plus existing guard tests), and a real verify change still blocks (existing worktree-must-not-change tests).
4. The run 40 sequence reaches review without blocking: new engine test.

### Definition of done
- Check the basicTruths files; no update needed. Update factory-design.md (done).
- Narrow tests, then full `pnpm -r test` once, plus typecheck. Logs saved.

### Edge cases
- merge-base fails, so fall back to baseSha.
- Agent edit plus a merge of main in the same step.
- Verify changes a file: still blocks.

### Regression checks
- guard.test.ts, verify-guard.test.ts, fix, resume and review engine tests.

<!-- factory:end run 46 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session c187b0d0-825c-4703-b8f0-ec021dfecbe7:
Changed: In packages/core/src/engine/engine.ts, the backlog revert now compares against the merge base of HEAD and the run's target branch. It falls back to run.baseSha if the merge base can't be found. Backlog changes that come in by merging the base, whether by the agent or the sync step, are no longer treated as agent edits. The verify worktree check has a new step, adoptFactoryCommits. If verify changed nothing but the factory's revert added a commit, the round's verify baseline moves to the new HEAD. Later verify attempts and the review step then don't count that commit as a change. I added two engine tests and a paragraph in factory-design.md describing the new behaviour. The two memory basicTruths files need no update: they only mention the backlog check and worktree snapshot at module level, and that is unchanged.
Verified: The two new tests failed with the engine change stashed and pass with it. The first reproduces the run 40 sequence: main gets a backlog commit, the implement agent runs `git merge main`, then sync, verify and review run. The run reaches awaiting-human, the merged backlog file is kept and no backlogReverted event is recorded. The second has the agent merge main and also add its own backlog file. Only the agent's file is reverted and commented on. The narrow run of src/engine and src/guard passed 520 of 520 tests. The existing verify-guard and engine "worktree must not change" tests still pass, so real verify changes still block. The full `pnpm -r test` passed: web 274, core 785 passed and 3 skipped, daemon 262. `pnpm -r typecheck` is clean. I did not run lint; the repo has no lint script.
Left: The baseline adoption in adoptFactoryCommits (acceptance criterion 2) has no test of its own. With the merge-base fix, the stale-base revert that caused run 40 can no longer happen, and I couldn't construct a factory-only revert commit during verify without a contrived setup. That criterion is covered only indirectly, by the run 40 reproduction reaching review without blocking.
Evidence: /Users/josh/.factory/runs/46/evidence/verification-plan.md: the plan saved before coding.
/Users/josh/.factory/runs/46/evidence/narrow-tests.log: engine and guard tests, 520 passed.
/Users/josh/.factory/runs/46/evidence/full-tests.log: full `pnpm -r test` output, all packages passed.
/Users/josh/.factory/runs/46/evidence/typecheck.log: `pnpm -r typecheck`, clean.
Plan file: saved before the first commit

Review of run 46 by opus: blocks merging
The merge-base fix stops the revert of backlog changes that arrive from main, and the new engine test reproduces run 40. Definition of done item 1 is not met: systemArchitecture.md lines 690 and 730-731 still describe the old base and the old verify baseline, although the implementer recorded "no update needed." Not blocking: no test reaches adoptFactoryCommits, and the backlog base now comes from refs/heads/<target>, which the agent can move with git update-ref.

Fix round 2 (review), session c187b0d0-825c-4703-b8f0-ec021dfecbe7:
Changed: Fixed the review's blocking item and the stale comment. I also added the recommended test, which exposed a real bug.
- systemArchitecture.md now describes the merge-base comparison (`backlogBaseRef`, with the `baseSha` fallback) and the baseline adoption. The review-step line mentions the "stored, possibly adopted" baseline.
- The comment on `verifyBaseline` in engine.ts now mentions the adoption exception.
- New engine test: moving `refs/heads/main` back during verify forces a factory revert commit. The run must still reach awaiting-human and record 2 baseline events.
- Bug found by that test: `listEvents` returns newest first, so `verifyBaseline`'s `.at(-1)` picked the oldest baseline. `adoptFactoryCommits` never took effect, and review blocked on factory's own commit. `verifyBaseline` now takes the newest baseline of the round (`.at(0)`).
Verified: The new test failed before the `.at(0)` fix: review blocked with "verify changed the worktree" and the backlog file path. It passes now, along with the two earlier tests. The full `pnpm -r test` passed: web 274, core 786 passed with 3 skipped, daemon 262. `pnpm -r typecheck` is clean. All work is committed, and no background commands are left running.
Left: I did not make the backlog base immune to an agent that moves `refs/heads/<target>`, for example `git branch -f main HEAD`. The review marked this as recommended, not blocking. Requiring `baseSha` to be an ancestor of the merge base would not catch that move, since `baseSha` is an ancestor of HEAD. A real fix needs the factory to record the target tip at the start of each step, which I did not do. The merge-base failure fallback to `baseSha` also still has no test.
Evidence: /Users/josh/.factory/runs/46/evidence/round-2/full-tests.log: full `pnpm -r test` output, all packages passed.
/Users/josh/.factory/runs/46/evidence/round-2/typecheck.log: `pnpm -r typecheck`, clean.

Review of run 46 by opus: nothing blocks merging
The round-1 blocking finding is addressed: systemArchitecture.md now describes the merge-base backlog comparison and the verify baseline adoption, and a new test reaches adoptFactoryCommits. All four acceptance criteria are met, and the newest-first lookup in verifyBaseline is correct. Two non-blocking concerns remain: the backlog base depends on refs/heads/<target>, which an agent can move, and the acceptance criterion 2 test passes a run in which the verify agent moved main's branch backward.

Evidence for run 46: 10 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-84?run=46
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-09T19:02:21Z

---

executor: factory 902bef6-dirty
run: 46
starting: worktree

---

author: factory
created: 2026-12-09T19:56:44Z

---

executor: factory
run: 46
merged: ab9ad936d86fd03b3758343aeec57813e218cea1
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 46 (branch factory/TASK-84-r1) into main as commit ab9ad936d86fd03b3758343aeec57813e218cea1.

Round 1:
Changed: In packages/core/src/engine/engine.ts, the backlog revert now compares against the merge base of HEAD and the run's target branch. It falls back to run.baseSha if the merge base can't be found. Backlog changes that come in by merging the base, whether by the agent or the sync step, are no longer treated as agent edits. The verify worktree check has a new step, adoptFactoryCommits. If verify changed nothing but the factory's revert added a commit, the round's verify baseline moves to the new HEAD. Later verify attempts and the review step then don't count that commit as a change. I added two engine tests and a paragraph in factory-design.md describing the new behaviour. The two memory basicTruths files need no update: they only mention the backlog check and worktree snapshot at module level, and that is unchanged.
Verified: The two new tests failed with the engine change stashed and pass with it. The first reproduces the run 40 sequence: main gets a backlog commit, the implement agent runs `git merge main`, then sync, verify and review run. The run reaches awaiting-human, the merged backlog file is kept and no backlogReverted event is recorded. The second has the agent merge main and also add its own backlog file. Only the agent's file is reverted and commented on. The narrow run of src/engine and src/guard passed 520 of 520 tests. The existing verify-guard and engine "worktree must not change" tests still pass, so real verify changes still block. The full `pnpm -r test` passed: web 274, core 785 passed and 3 skipped, daemon 262. `pnpm -r typecheck` is clean. I did not run lint; the repo has no lint script.
Left: The baseline adoption in adoptFactoryCommits (acceptance criterion 2) has no test of its own. With the merge-base fix, the stale-base revert that caused run 40 can no longer happen, and I couldn't construct a factory-only revert commit during verify without a contrived setup. That criterion is covered only indirectly, by the run 40 reproduction reaching review without blocking.

Round 2:
Changed: Fixed the review's blocking item and the stale comment. I also added the recommended test, which exposed a real bug.
- systemArchitecture.md now describes the merge-base comparison (`backlogBaseRef`, with the `baseSha` fallback) and the baseline adoption. The review-step line mentions the "stored, possibly adopted" baseline.
- The comment on `verifyBaseline` in engine.ts now mentions the adoption exception.
- New engine test: moving `refs/heads/main` back during verify forces a factory revert commit. The run must still reach awaiting-human and record 2 baseline events.
- Bug found by that test: `listEvents` returns newest first, so `verifyBaseline`'s `.at(-1)` picked the oldest baseline. `adoptFactoryCommits` never took effect, and review blocked on factory's own commit. `verifyBaseline` now takes the newest baseline of the round (`.at(0)`).
Verified: The new test failed before the `.at(0)` fix: review blocked with "verify changed the worktree" and the backlog file path. It passes now, along with the two earlier tests. The full `pnpm -r test` passed: web 274, core 786 passed with 3 skipped, daemon 262. `pnpm -r typecheck` is clean. All work is committed, and no background commands are left running.
Left: I did not make the backlog base immune to an agent that moves `refs/heads/<target>`, for example `git branch -f main HEAD`. The review marked this as recommended, not blocking. Requiring `baseSha` to be an ancestor of the merge base would not catch that move, since `baseSha` is an ancestor of HEAD. A real fix needs the factory to record the target tip at the start of each step, which I did not do. The merge-base failure fallback to `baseSha` also still has no test.

Review: nothing blocked merging. The round-1 blocking finding is addressed: systemArchitecture.md now describes the merge-base backlog comparison and the verify baseline adoption, and a new test reaches adoptFactoryCommits. All four acceptance criteria are met, and the newest-first lookup in verifyBaseline is correct. Two non-blocking concerns remain: the backlog base depends on refs/heads/<target>, which an agent can move, and the acceptance criterion 2 test passes a run in which the verify agent moved main's branch backward.
<!-- SECTION:FINAL_SUMMARY:END -->
