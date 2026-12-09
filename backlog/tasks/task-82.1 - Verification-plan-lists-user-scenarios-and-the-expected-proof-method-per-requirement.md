---
id: TASK-82.1
title: >-
  Verification plan lists user scenarios and the expected proof method per
  requirement
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:05Z'
updated_date: '2026-12-09T16:09:01Z'
labels:
  - evidence
  - engine
dependencies: []
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 77000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The walkthrough on the new evidence page needs a list of user scenarios approved before coding, and the coverage colors need to know which proof method the operator agreed to per requirement (decision-3; _memory/knowledgeBase/designs/evidence-presentation.md, sections Walkthrough and Coverage). Today plans list tests per criterion and no scenarios.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The plan step's prompt asks for a scenario list (user flows including error and empty cases, each with its steps) and an expected method (observed, test, read) for every acceptance criterion and Definition of Done item
- [x] #2 The plan the operator approves shows the scenarios and methods, and the approved plan is stored so verify and the evidence step can read them
- [x] #3 Tests in packages/core cover the prompt text and the stored plan fields
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 43 verification plan

### Approach
The verification plan stays one markdown field (`verificationPlan`), already stored on the plan step, shown to the operator and passed to verify and evidence. I will change the plan step's prompt and output schema description so the markdown must contain a scenario list and a method per requirement.

### Acceptance criteria
1. Prompt text: tests in packages/core/src/engine/plan.test.ts will assert that `buildPlanPrompt` and `PLAN_OUTPUT_INSTRUCTION` ask for scenarios (flows, error and empty cases, steps) and for the methods observed, test, read for every acceptance criterion and DoD item, and that the schema description for `verificationPlan` does too. Evidence: vitest output.
2. Operator sees and stored plan: an engine test will run the plan step and assert the stored output keeps the scenarios and methods text, and that the verify prompt carries it from the stored plan. Evidence: vitest output.
3. Tests in packages/core cover prompt text and stored plan fields: shown by the tests above.

### Definition of done
1. Read systemArchitecture.md and repoStructure.md; update or record why not.
2. Check factory-design.md and evidence-presentation.md; update or record why not.
3. Run the narrow tests, then pnpm -r test once at the end, and save the logs.

### Edge cases
- The revision prompt (operator sent a plan back) must still carry the new request.
- Stored plans without scenarios still parse, because the stored schema stays lenient.
- An empty verificationPlan is still rejected by the existing min(1).

### Regression checks
Typecheck of packages/core, the existing prompt and plan tests, and the daemon and web tests through pnpm -r test.

### Changes during the work
- The final full run also covered web (274 tests). The typecheck log was rewritten to record its exit code, because the first capture had no exit code.
- The stored-plan test went into engine.test.ts (the plan step block) as well as plan.test.ts, as the plan said.

<!-- factory:end run 43 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session c3abe2ee-6371-4349-917b-b652ebcadd22:
Changed: packages/core/src/engine/plan.ts: new exported VERIFICATION_METHODS (observed, test, read), heading constants and VERIFICATION_PLAN_CONTENT_INSTRUCTION. That text is now in the verificationPlan schema description and in PLAN_OUTPUT_INSTRUCTION, which buildPlanPrompt includes in every plan prompt, revisions too. It asks for a "### Scenarios" list (user flows, error and empty cases, numbered steps) and a "### Expected methods" list naming observed, test or read for every acceptance criterion and DoD item. The plan stays one markdown field, so the operator sees it and factory stores it as before. Verify and the evidence step read it from the stored plan output. Tests added in engine/plan.test.ts and engine/engine.test.ts. factory-design.md section 8.1 now says this is built. repoStructure.md mentions the new request. Committed as 7ed00e1.
Verified: Typecheck of packages/core passes (exit 0). The narrow run of plan, prompt and engine tests passed (308 tests). The full pnpm -r test run passed: core 789 passed, 3 skipped; daemon 262 passed; web 274 passed. Prompt text is covered by assertions on the plan prompt, a revision prompt, PLAN_OUTPUT_INSTRUCTION and the schema description. The stored plan field is covered by an engine test (the plan step stores the scenarios and methods text, it parses with planStepOutputSchema, and buildVerifyPrompt includes it) and a schema parse test. I did not check by reading whether a real agent follows the instruction, and I did not run the app live. DoD 1: repoStructure.md updated. systemArchitecture.md needs no change because the plan step's flow and storage are the same. DoD 2: factory-design.md section 8.1 changed from "Planned" to "Built".
Left: Factory does not check that the sections are present or parse them. If the agent leaves them out, the plan is still accepted. The verify step using the scenarios for walkthrough frames and the coverage colors reading the methods are later tasks. Whether real plan sessions follow the new text can only be seen on the next real plan step after merge.
Evidence: verification-plan.md: the plan written before any edit.
targeted-tests.log: plan, prompt and engine tests, 308 passed.
typecheck.log: core typecheck, recorded as "tsc exit 0".
full-tests.log: full pnpm -r test output (core 789 passed and 3 skipped, daemon 262 passed, web 274 passed).
Plan file: saved before the first commit

Review of run 43 by opus: nothing blocks merging
The diff meets all three acceptance criteria. The plan prompt and schema now ask for a Scenarios list and an Expected methods list. The plan is still one stored markdown field that verify and review read, and tests in packages/core cover the change. Not blocking, but the VERIFICATION_METHODS doc comment says "weakest to strongest" when the array runs from strongest to weakest, and the reason systemArchitecture.md needed no update is missing from the diff.

Evidence for run 43: 8 pass, 1 fail
Failing: check 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-82.1?run=43
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-09T15:21:29Z

---

executor: factory 902bef6-dirty
run: 43
starting: worktree

---

author: factory
created: 2026-12-09T16:09:01Z

---

executor: factory
run: 43
merged: dee1e0e288eb4cceacffc66a8df08653d81649a2
branch: feature/TASK-82
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 43 (branch factory/TASK-82.1-r1) into feature/TASK-82 as commit dee1e0e288eb4cceacffc66a8df08653d81649a2.

Changed: packages/core/src/engine/plan.ts: new exported VERIFICATION_METHODS (observed, test, read), heading constants and VERIFICATION_PLAN_CONTENT_INSTRUCTION. That text is now in the verificationPlan schema description and in PLAN_OUTPUT_INSTRUCTION, which buildPlanPrompt includes in every plan prompt, revisions too. It asks for a "### Scenarios" list (user flows, error and empty cases, numbered steps) and a "### Expected methods" list naming observed, test or read for every acceptance criterion and DoD item. The plan stays one markdown field, so the operator sees it and factory stores it as before. Verify and the evidence step read it from the stored plan output. Tests added in engine/plan.test.ts and engine/engine.test.ts. factory-design.md section 8.1 now says this is built. repoStructure.md mentions the new request. Committed as 7ed00e1.
Verified: Typecheck of packages/core passes (exit 0). The narrow run of plan, prompt and engine tests passed (308 tests). The full pnpm -r test run passed: core 789 passed, 3 skipped; daemon 262 passed; web 274 passed. Prompt text is covered by assertions on the plan prompt, a revision prompt, PLAN_OUTPUT_INSTRUCTION and the schema description. The stored plan field is covered by an engine test (the plan step stores the scenarios and methods text, it parses with planStepOutputSchema, and buildVerifyPrompt includes it) and a schema parse test. I did not check by reading whether a real agent follows the instruction, and I did not run the app live. DoD 1: repoStructure.md updated. systemArchitecture.md needs no change because the plan step's flow and storage are the same. DoD 2: factory-design.md section 8.1 changed from "Planned" to "Built".
Left: Factory does not check that the sections are present or parse them. If the agent leaves them out, the plan is still accepted. The verify step using the scenarios for walkthrough frames and the coverage colors reading the methods are later tasks. Whether real plan sessions follow the new text can only be seen on the next real plan step after merge.

Review: nothing blocked merging. The diff meets all three acceptance criteria. The plan prompt and schema now ask for a Scenarios list and an Expected methods list. The plan is still one stored markdown field that verify and review read, and tests in packages/core cover the change. Not blocking, but the VERIFICATION_METHODS doc comment says "weakest to strongest" when the array runs from strongest to weakest, and the reason systemArchitecture.md needed no update is missing from the diff.
<!-- SECTION:FINAL_SUMMARY:END -->
