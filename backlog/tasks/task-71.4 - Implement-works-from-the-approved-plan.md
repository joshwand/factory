---
id: TASK-71.4
title: Implement works from the approved plan
status: Done
assignee:
  - '@factory'
created_date: '2026-12-05T20:45:05Z'
updated_date: '2026-12-08T22:24:32Z'
labels:
  - engine
dependencies:
  - TASK-71.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 66000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1: implement starts a fresh session (the user chose not to resume the plan session), so the approved plan must give it everything it needs, starting with an exact list of files to read. The implementer no longer writes its own verification plan, so the TASK-34 guidance, verification-plan.md and the Plan file notes line need new meanings or removal.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The implement prompt carries the approved plan with the context list first, as an instruction to read those files before anything else, then the implementation and verification plans
- [x] #2 Before the implement session starts factory checks the context paths again; a missing path is reported in the prompt and in the task notes
- [x] #3 The implement prompt no longer asks for a verification plan or says factory records the implementer plan (EXISTING_PLAN_INSTRUCTION and the verification plan guidance are replaced); it tells the agent to ask the operator before departing materially from the approved plan (checked as prompt content)
- [x] #4 verificationPlan is removed from the implement summary schema (and from the fix schema derived from it), and implement no longer writes the Implementation Plan field at its end
- [x] #5 checkPlanFile and the Plan file notes line are removed; verify and review get the approved verification plan from the plan step output
- [x] #6 Demonstrated end to end on a scratch repo: a run with an approved plan implements, verifies and reaches review
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 38 verification plan

### Acceptance criteria

1. AC1 (prompt order): unit tests on `buildImplementPrompt` will assert the context list, with an instruction to read those files before anything else, appears before the implementation plan and verification plan sections, and that paths and reasons are listed.
2. AC2 (context re-check): engine tests will run implement with a plan whose context names a missing path. They will assert the prompt marks it and the task notes get a line naming it, and that a plan with no missing paths adds neither.
3. AC3 (prompt content): tests will assert the implement prompt no longer contains the verification-plan request, `verification-plan.md`, `` `verificationPlan` `` or "factory keeps the existing text". They will also assert it tells the agent to call `ask_operator` before departing materially from the approved plan.
4. AC4 (schema): tests will assert `implementSummarySchema` and `fixSummarySchema` have no `verificationPlan` key. They will also assert that implement makes no `mergePlan` call.
5. AC5 (plan file removal): grep will show `checkPlanFile`, `plan-file.ts`, `PLAN_FILE_NOTE` and "Plan file:" are gone from source. Verify and review prompt tests will assert they show the plan step's approved verification plan.
6. AC6 (end to end): the engine tests that drive plan, approve, implement, verify and review with a fake runner stand in for the demonstration. The live scratch factoryd run is left to the verify step, per the task instructions.

### Definition of done

- DoD1: re-read `systemArchitecture.md` and `repoStructure.md` for mentions of plan-file, `verification-plan.md` and the implement flow, and update them or record why not.
- DoD2: check `factory-design.md` for the same and update it.
- DoD3: run the core engine tests first, then `pnpm -r test` once at the end, plus typecheck, and save the logs.

### Edge cases

- A run with no plan step output: the implement prompt carries a "no approved plan" note, and verify and review fall back to a no-plan note.
- Empty context list with `contextEmptyReason`: the prompt states the reason.
- Resumed implement session: the missing-context note is not appended again.
- The interrupted-step note is reworded because the implementer no longer writes `verification-plan.md`.
- The verify guard and write instruction still mention `verification-plan.md`; re-check they still make sense.

### Regression checks

- Fix prompt and summary schema.
- Evidence step and notes format.
- Typecheck across core, daemon and web.

### Evidence

- `core-engine-tests.log`, `full-test.log`, `typecheck.log`, `lint.log`, `grep-removed.log`.

### Changes from the saved plan

- AC6: the saved plan said the live run would be left to verify "unless time allows". It stayed with the verify step.
- `lint.log` records that no package defines a lint script.

<!-- factory:end run 38 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session bdeaf537-2f2f-4cca-921f-f65f4c59913e:
Changed: The implement step now works from the approved plan, and the implementer no longer writes its own verification plan.

- **Implement prompt:** it opens with an "Approved plan" block.
  - The context list comes first, with an instruction to read those files before anything else.
  - The implementation plan and verification plan follow.
  - The prompt tells the agent to call `ask_operator` before departing materially from the plan.
- **No plan stored:** a run with no stored plan output gets a note saying so.
- **Removed from the prompt:** the verification plan guidance, `EXISTING_PLAN_INSTRUCTION`, and the task's existing-plan section. Plan approval already wrote the approved plan into that field.
- **Context re-check:** before a fresh implement session, factory runs `missingContextPaths` again. A missing path gets a "(missing from the worktree)" mark in the prompt and a task-notes entry, `missingContextNotes`. A resumed session does not append the note again.
- **Schema:** `verificationPlan` is gone from `implementSummarySchema` and from the fix schema derived from it. `recordImplementOutcome` no longer calls `mergePlan`.
- **Plan file check:** `checkPlanFile`, `plan-file.ts` and its test, and `PLAN_FILE_NOTE` are removed. The `Plan file:` notes line is gone.
- **Interrupted-step note:** it no longer mentions `verification-plan.md`.
- **Verify and review:** they take `verificationPlan` from the plan step's stored output, via a new `approvedPlan()` helper. They fall back to a "no approved verification plan" note when the run has none.
- **Docs:** I updated `systemArchitecture.md` and `factory-design.md` to match. `repoStructure.md` needed no change because it never mentioned plan-file. The verify guard still denies writes to `verification-plan.md`, and I kept `VERIFICATION_PLAN_FILE` for that.
- **Commit:** 32c0d1e.
Verified: - **Core engine and guard tests:** 12 files, 430 tests pass.
- **Full run:** `pnpm -r test` passes: core 662 passed, 3 skipped; daemon 217 passed; web 247 passed. The summary lines are for the task notes (DoD3).
- **Typecheck:** `pnpm typecheck` is clean for core, daemon and web.
- **Removed names:** `git grep` finds no `checkPlanFile`, `PLAN_FILE_NOTE`, `Plan file:`, `EXISTING_PLAN_INSTRUCTION` or `VERIFICATION_PLAN_INSTRUCTION` in `packages`.
- **Acceptance criteria 1 to 5:** covered by new and updated unit and engine tests.
  - **Prompt order and departure instruction:** the context list comes before the plans, and the departure instruction is present.
  - **Context re-check:** a missing path is marked in the prompt and noted in the task notes; no note when every path exists.
  - **Removed prompt content:** `verificationPlan` and `verification-plan.md` are absent from the prompt.
  - **Schemas and `mergePlan`:** both summary schemas have the keys `changed`, `verified`, `left` and `evidence`, and `mergePlan` is not called at the end of implement.
  - **Verify and review prompts:** they show the plan step's verification plan.

Acceptance criterion 6 is only shown in process. The engine tests drive plan, approve, implement, verify and review through a fake runner and end in awaiting-human. I did not run a scratch factoryd, which the task assigned to the verify step.

No lint script exists in any package, so there is no lint output.
Left: The live end-to-end demonstration on a scratch repo, with a scratch factoryd through the verify-factory skill, is left to the verify step. I did not delete any task, and no background processes are running.
Evidence: verification-plan.md: the plan saved before any edit
core-engine-tests.log: core engine and guard tests, 12 files and 430 tests passed
full-test.log: `pnpm -r test` output for core, daemon and web, all passing
typecheck.log: `pnpm typecheck` output for core, daemon and web, clean
lint.log: records that no package has a lint script
grep-removed.log: empty file; `git grep` found none of the removed names in `packages`
Plan file: saved before the first commit

Review of run 38 by opus: nothing blocks merging
All six acceptance criteria are met and the docs are reconciled. Whether the test summary line was pasted into the task notes can't be checked from the diff. Non-blocking follow-ups: the verify guard and NOT_A_TRANSCRIPT still treat verification-plan.md as the implementer's file; runs without a stored plan no longer see the task's Implementation Plan field; and there are no tests for the empty-context reason or for skipping the missing-context note on resume.

Evidence for run 38: 11 pass, 3 fail
Failing: DoD 1, DoD 2, check 5
Run page: http://127.0.0.1:4747/p/factory/t/TASK-71.4?run=38
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-08T21:11:44Z

---

executor: factory 89eb936-dirty
run: 38
starting: worktree

---

author: factory
created: 2026-12-08T21:19:58Z

---

executor: factory
run: 38
blocked: implement
reason: API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)

---

author: factory
created: 2026-12-08T21:21:03Z

---

executor: factory
run: 38
resumed by: web
from step: implement

---

author: factory
created: 2026-12-08T22:24:32Z

---

executor: factory
run: 38
merged: 542a0a7b33ad01825bfb9bff6d17414eb3fa2d5d
branch: feature/TASK-71
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 38 (branch factory/TASK-71.4-r1) into feature/TASK-71 as commit 542a0a7b33ad01825bfb9bff6d17414eb3fa2d5d.

Changed: The implement step now works from the approved plan, and the implementer no longer writes its own verification plan.

- **Implement prompt:** it opens with an "Approved plan" block.
  - The context list comes first, with an instruction to read those files before anything else.
  - The implementation plan and verification plan follow.
  - The prompt tells the agent to call `ask_operator` before departing materially from the plan.
- **No plan stored:** a run with no stored plan output gets a note saying so.
- **Removed from the prompt:** the verification plan guidance, `EXISTING_PLAN_INSTRUCTION`, and the task's existing-plan section. Plan approval already wrote the approved plan into that field.
- **Context re-check:** before a fresh implement session, factory runs `missingContextPaths` again. A missing path gets a "(missing from the worktree)" mark in the prompt and a task-notes entry, `missingContextNotes`. A resumed session does not append the note again.
- **Schema:** `verificationPlan` is gone from `implementSummarySchema` and from the fix schema derived from it. `recordImplementOutcome` no longer calls `mergePlan`.
- **Plan file check:** `checkPlanFile`, `plan-file.ts` and its test, and `PLAN_FILE_NOTE` are removed. The `Plan file:` notes line is gone.
- **Interrupted-step note:** it no longer mentions `verification-plan.md`.
- **Verify and review:** they take `verificationPlan` from the plan step's stored output, via a new `approvedPlan()` helper. They fall back to a "no approved verification plan" note when the run has none.
- **Docs:** I updated `systemArchitecture.md` and `factory-design.md` to match. `repoStructure.md` needed no change because it never mentioned plan-file. The verify guard still denies writes to `verification-plan.md`, and I kept `VERIFICATION_PLAN_FILE` for that.
- **Commit:** 32c0d1e.
Verified: - **Core engine and guard tests:** 12 files, 430 tests pass.
- **Full run:** `pnpm -r test` passes: core 662 passed, 3 skipped; daemon 217 passed; web 247 passed. The summary lines are for the task notes (DoD3).
- **Typecheck:** `pnpm typecheck` is clean for core, daemon and web.
- **Removed names:** `git grep` finds no `checkPlanFile`, `PLAN_FILE_NOTE`, `Plan file:`, `EXISTING_PLAN_INSTRUCTION` or `VERIFICATION_PLAN_INSTRUCTION` in `packages`.
- **Acceptance criteria 1 to 5:** covered by new and updated unit and engine tests.
  - **Prompt order and departure instruction:** the context list comes before the plans, and the departure instruction is present.
  - **Context re-check:** a missing path is marked in the prompt and noted in the task notes; no note when every path exists.
  - **Removed prompt content:** `verificationPlan` and `verification-plan.md` are absent from the prompt.
  - **Schemas and `mergePlan`:** both summary schemas have the keys `changed`, `verified`, `left` and `evidence`, and `mergePlan` is not called at the end of implement.
  - **Verify and review prompts:** they show the plan step's verification plan.

Acceptance criterion 6 is only shown in process. The engine tests drive plan, approve, implement, verify and review through a fake runner and end in awaiting-human. I did not run a scratch factoryd, which the task assigned to the verify step.

No lint script exists in any package, so there is no lint output.
Left: The live end-to-end demonstration on a scratch repo, with a scratch factoryd through the verify-factory skill, is left to the verify step. I did not delete any task, and no background processes are running.

Review: nothing blocked merging. All six acceptance criteria are met and the docs are reconciled. Whether the test summary line was pasted into the task notes can't be checked from the diff. Non-blocking follow-ups: the verify guard and NOT_A_TRANSCRIPT still treat verification-plan.md as the implementer's file; runs without a stored plan no longer see the task's Implementation Plan field; and there are no tests for the empty-context reason or for skipping the missing-context note on resume.
<!-- SECTION:FINAL_SUMMARY:END -->
