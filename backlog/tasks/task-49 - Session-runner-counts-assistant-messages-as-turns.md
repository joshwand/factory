---
id: TASK-49
title: Session runner counts assistant messages as turns
status: Done
assignee:
  - '@factory'
created_date: '2026-12-01T23:06:01Z'
updated_date: '2026-12-02T08:06:09Z'
labels:
  - m2
  - runner
dependencies: []
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while checking TASK-34 (2026-12-01). The session runner's own turn limit (packages/core/src/runner/sdk-runner.ts, the `turns += 1` on every assistant message with no parent_tool_use_id after the first result) counts each assistant message as a turn. The Agent SDK sends one assistant message per content block, so a model turn with text plus a tool call, or several tool calls, counts as two or more. On the scratch repo, runs 12 and 13 of TASK-10 were blocked with "factory turn limit reached" (exit factory_max_turns) while the SDK reported 16 turns in run 13 against perStepTurns 40; its transcript has 42 assistant lines. TASK-34's prompt asks agents for more tool calls (saving evidence), so real runs hit this more often.

Count turns the way the SDK does: group assistant messages by their message id (one API response) or count model responses, and keep factory's abort at the SDK limit plus the slack. Check the recorded step turns too.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Factory's turn count matches the SDK's num_turns for a session with multi-block turns (test with recorded SDK messages)
- [ ] #2 A live run with many tool calls is not stopped before the SDK's own limit
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 11 verification plan

### Acceptance criteria
1. Unit tests in sdk-runner.test.ts feed assistant messages that share a message.id (text plus tool_use blocks) and assert turns equals the response count. They also assert that a block count above the limit does not trip the abort.
2. For the live run, check whether the live test can run cheaply. If not, say so and rely on the unit test where blocks exceed the limit and responses do not. (Change: the live test was not run, and this is reported as unverified.)

### Edge cases
- Messages with no id count once each.
- Sub-agent messages and the /rename messages are still excluded.
- The existing overshoot abort test keeps passing.
- The fallback step turns use the same counter.

### Regressions
Run the runner tests, typecheck, and the full `pnpm -r test` once.

### Definition of done
Review and update the architecture note. Check the design doc and update it only if it conflicts. Save the test summary lines in the evidence folder.

<!-- factory:end run 11 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Seen in the TASK-39 live demo (2026-12-01, evidence in ../../_memory/knowledgeBase/evidence/TASK-39/live-demo.md): turns and cost recorded per step look cumulative across a resumed session. Run 1 step 4 (implement, asked) recorded 7 turns and $0.0729. After the reply, step 8 on the same session 03a21d74 recorded 11 turns and $0.1194. TASK-33's demo showed the same pattern ($0.0345, then $0.0552). The steps row and the factoryd log line agree, so the figures come from the runner, probably from the SDK result's session totals. Check whether step turns and cost should be the difference from the previous step on the same session, and whether run cost sums double-count them.

Session b4c677e1-f526-428c-8886-24efd62f4cd3:
Changed: packages/core/src/runner/sdk-runner.ts now counts a turn as one model response. Consecutive top-level assistant messages with the same message.message.id count once, and a message with no id counts once. The abort at the SDK limit plus 1 is unchanged, and the fallback step turns (used when no result message arrives) use the same counter. The SDK sends one assistant message per content block, so before this change a response with text plus a tool call counted as 2 or more turns. I added 3 tests in sdk-runner.test.ts and updated the runner paragraph in _memory/basicTruths/systemArchitecture.md. Committed as f82ab83.
Verified: Runner tests: 25 of 25 pass, including the 3 new ones. They cover 7 blocks across 3 responses counting as 3 turns, 20 blocks across 5 responses with limit 5 not being stopped, and an abort once distinct responses pass limit+1. `pnpm -r typecheck` is clean. The full `pnpm -r test` passes: web 168, core 440 passed with 2 skipped, daemon 148. Because the test messages are hand-built with shared ids and not copied from a real SDK transcript, criterion 1 is shown on synthetic messages only. Definition of done: I reviewed systemArchitecture.md and updated it. I did not edit repoStructure.md, because no file or package layout changed. I made no change to factory-design.md, since its turn-limit text (perStepTurns, the SDK maxTurns) does not describe how turns are counted.
Left: Criterion 2 (a live run with many tool calls) was not run against the real SDK. The unit test where the block count exceeds the limit but the response count does not stands in for it. Worth rerunning a TASK-10-style scratch run to confirm. The recorded step turns come from the SDK's result.num_turns when a result arrives, so I did not change them.
Evidence: /Users/josh/.factory/runs/11/evidence/verification-plan.md: the plan saved before coding
/Users/josh/.factory/runs/11/evidence/runner-tests.log: sdk-runner.test.ts run, 25 passed
/Users/josh/.factory/runs/11/evidence/typecheck.log: pnpm -r typecheck output, clean
/Users/josh/.factory/runs/11/evidence/full-test.log: full pnpm -r test output (web 168, core 440 passed with 2 skipped, daemon 148)
Plan file: saved before the first commit

Evidence for run 11: 3 pass, 4 fail
Failing: AC 2, DoD 1, DoD 2, check 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-49?run=11

Merged to main as 2a8f45c (2026-12-02). After the merge: sdk-runner.test.ts 25 passed; pnpm -r typecheck clean; pnpm -r test: web 168 passed, core 440 passed | 2 skipped, daemon 148 passed.
AC 1 is checked on hand-built test messages that share message ids, not a recorded SDK transcript.
AC 2 is left unchecked: no live run against the real SDK was done. The user chose to close the task with it unverified.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-02T07:56:02Z

---

executor: factory c2cebde-dirty
run: 11
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Factory's session runner now counts one turn per model response instead of one per assistant message. The SDK sends one assistant message per content block, so a response with text plus tool calls used to count as several turns and runs hit "factory turn limit reached" well before the SDK's own limit. Consecutive top-level assistant messages with the same message.id now count once; a message with no id counts once. The abort at SDK limit + 1 and the fallback step turns use the same counter. 3 new unit tests in sdk-runner.test.ts; systemArchitecture.md updated.

Verification: runner tests 25/25, typecheck clean, full pnpm -r test passes (web 168, core 440 + 2 skipped, daemon 148).

Unverified: AC 2 (a live run with many tool calls is not stopped early) was not exercised against the real SDK. A TASK-10-style scratch run would confirm it.
<!-- SECTION:FINAL_SUMMARY:END -->
