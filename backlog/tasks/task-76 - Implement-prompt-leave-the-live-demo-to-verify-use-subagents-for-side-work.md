---
id: TASK-76
title: 'Implement prompt: leave the live demo to verify, use subagents for side work'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-07T08:42:07Z'
updated_date: '2026-12-07T23:45:09Z'
labels:
  - engine
dependencies: []
ordinal: 72000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Implement steps are reaching the per-step turn limit (TASK-73 run 1 and TASK-72.2 run 1 stopped at 80 turns; TASK-72.1 and TASK-71.1 used 79 and 78). TASK-72.2 run 1 made 81 top-level tool calls, 79 of them shell commands, no subagents, and spent its last ten minutes driving a live verify-factory demo, which the verify step repeats. Factory counts only top-level responses as turns, so work done in a subagent does not use up the step turns, though it still costs money against perRunUsd.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The implement and fix prompts tell the agent to run the project checks and save their output as evidence, and to leave live app demonstrations (for example a scratch factoryd through the verify-factory skill) to the verify step unless a criterion can only be checked that way while coding
- [x] #2 The implement and fix prompts tell the agent to delegate broad code searches and other self-contained side work to subagents, and to keep the main session for planning, editing and committing
- [x] #3 Prompt tests assert both instructions are present
- [ ] #4 Checked on the next real implement step: its transcript shows the subagent use and no live demo, and its turn count is recorded in the task notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 30 verification plan

### Plan

- AC1 and AC2: add LEAVE_LIVE_DEMO_INSTRUCTION and USE_SUBAGENTS_INSTRUCTION to engine/prompt.ts and include them in buildImplementPrompt and buildFixPrompt. Show them with the prompt tests.
- AC3: assert both constants in prompt.test.ts and fix.test.ts, and run vitest on those files.
- AC4: cannot be shown in this run. It needs the next real implement step, so it goes under "left".
- DoD 1: review systemArchitecture.md and repoStructure.md and update them only if they describe prompt contents.
- DoD 2: check factory-design.md and update it if it describes the implement prompt.
- DoD 3: run the narrow tests, then `pnpm -r test` once, and save the logs.
- Edge cases: the resume note stays last in both prompts, the verify prompt does not get these instructions, and the existing prompt tests still pass.
- Evidence: narrow-tests.log, full-tests.log, typecheck.log.
- Change: the saved plan also listed rendered-prompts.txt. I did not produce it, because the string-containment tests cover the same ground.

<!-- factory:end run 30 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session ccdb6e79-40fc-49a9-9338-bf3212c7afc3:
Changed: packages/core/src/engine/prompt.ts has two new constants, LEAVE_LIVE_DEMO_INSTRUCTION and USE_SUBAGENTS_INSTRUCTION. Both are added to the implement prompt (prompt.ts) and the fix prompt (fix.ts). The first tells the agent to run the project checks, save their output as evidence, and leave live app demos such as a scratch factoryd through verify-factory to the verify step. The exception is a criterion that can only be checked that way while coding. The second tells the agent to delegate broad code searches and self-contained side work to subagents, and keep the main session for planning, editing and committing. prompt.test.ts and fix.test.ts assert both. prompt.test.ts also asserts the verify prompt does not contain them. factory-design.md, in the line about the background-command instruction, now says what the two prompts tell the agent. I committed this on the branch.
Verified: The prompt and fix tests pass (28 tests). `tsc --noEmit` on packages/core printed no errors. The full `pnpm -r test` passed: core 661 passed and 3 skipped, daemon 206 passed, web 228 passed. I skipped the live demo on purpose, as the new instruction says. For DoD 1, I grepped _memory/basicTruths for prompt wording and found nothing that describes these instructions. systemArchitecture.md and repoStructure.md need no change, because only prompt text changed and no files, modules or flows. DoD 2 is the factory-design.md update above.
Left: Acceptance criterion 4 is not done. It needs the next real implement step: check that its transcript shows subagent use and no live demo, and record its turn count in the task notes. I did not run a rendered-prompt check, so verification-plan.md names a rendered-prompts.txt that was never saved.
Evidence: verification-plan.md: the plan saved before coding.
narrow-tests.log: vitest on prompt.test.ts and fix.test.ts, 2 files and 28 tests passed.
typecheck.log: `tsc --noEmit` output for packages/core, empty because it reported no errors.
full-tests.log: full `pnpm -r test` output; core 661 passed and 3 skipped, daemon 206 passed, web 228 passed.
Plan file: saved before the first commit

Review of run 30 by opus: nothing blocks merging
Acceptance criteria 1-3 are met: both new instructions are in the implement and fix prompts, the verify prompt does not get them, and tests check this. Acceptance criterion 4 (check the next real implement step's transcript and record its turn count) stays open until a later run. Minor, non-blocking point: the Factory-specific example (factoryd, verify-factory) goes to every project's prompt.

Evidence for run 30: 6 pass, 5 fail
Failing: AC 4, DoD 1, DoD 2, check 1, check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-76?run=30
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-07T09:53:36Z

---

executor: factory de8dca1-dirty
run: 30
starting: worktree

---

author: factory
created: 2026-12-07T23:45:09Z

---

executor: factory
run: 30
merged: 9801f310fe48c12b8b67163ef4277e63f04a4f01
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 30 (branch factory/TASK-76-r1) into main as commit 9801f310fe48c12b8b67163ef4277e63f04a4f01.

Changed: packages/core/src/engine/prompt.ts has two new constants, LEAVE_LIVE_DEMO_INSTRUCTION and USE_SUBAGENTS_INSTRUCTION. Both are added to the implement prompt (prompt.ts) and the fix prompt (fix.ts). The first tells the agent to run the project checks, save their output as evidence, and leave live app demos such as a scratch factoryd through verify-factory to the verify step. The exception is a criterion that can only be checked that way while coding. The second tells the agent to delegate broad code searches and self-contained side work to subagents, and keep the main session for planning, editing and committing. prompt.test.ts and fix.test.ts assert both. prompt.test.ts also asserts the verify prompt does not contain them. factory-design.md, in the line about the background-command instruction, now says what the two prompts tell the agent. I committed this on the branch.
Verified: The prompt and fix tests pass (28 tests). `tsc --noEmit` on packages/core printed no errors. The full `pnpm -r test` passed: core 661 passed and 3 skipped, daemon 206 passed, web 228 passed. I skipped the live demo on purpose, as the new instruction says. For DoD 1, I grepped _memory/basicTruths for prompt wording and found nothing that describes these instructions. systemArchitecture.md and repoStructure.md need no change, because only prompt text changed and no files, modules or flows. DoD 2 is the factory-design.md update above.
Left: Acceptance criterion 4 is not done. It needs the next real implement step: check that its transcript shows subagent use and no live demo, and record its turn count in the task notes. I did not run a rendered-prompt check, so verification-plan.md names a rendered-prompts.txt that was never saved.

Review: nothing blocked merging. Acceptance criteria 1-3 are met: both new instructions are in the implement and fix prompts, the verify prompt does not get them, and tests check this. Acceptance criterion 4 (check the next real implement step's transcript and record its turn count) stays open until a later run. Minor, non-blocking point: the Factory-specific example (factoryd, verify-factory) goes to every project's prompt.
<!-- SECTION:FINAL_SUMMARY:END -->
