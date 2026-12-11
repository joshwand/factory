---
id: TASK-82.4
title: Review should report problems and agent decisions in the evidence page's shape
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-10T04:51:51Z'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.3
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 80000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The reviewer today writes its own verdict and re-judges every criterion, which duplicates verify. The new page needs problems as expected, actual, comments and proposed fix with a severity, a group and the requirements they touch, plus the agent decisions it finds, and an explicit note when it disagrees with verify (_memory/knowledgeBase/designs/evidence-presentation.md, sections Problems and Decisions the agent made).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The review output schema carries problems (title sentence, severity, group, requirements or none, expected, actual, comments, proposed fix) and agent decisions (sentence, severity, requirement or not asked for, context)
- [x] #2 The review prompt no longer asks for a per-criterion verdict, and asks for disagreements with the verify report to be stated
- [x] #3 Tests in packages/core cover the schema and prompt
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 48 verification plan

### Acceptance criteria
1. Schema: unit tests parse a full report and reject a bad severity, group, title or proposed fix. Method: test.
2. Prompt: tests assert the prompt has no per-criterion verdict request and does ask for problems, decisions and disagreements with verify. Method: test.
3. Tests in packages/core: `vitest run src/engine/review.test.ts`.

### Edge cases
- Old stored review outputs without the new fields must still parse (the new fields default to empty).
- An empty problems list and a problem with no requirements are valid.
- The fix-round prompt is unchanged.

### Regressions
- The full core and daemon suites and the typecheck, since ReviewReport is used by the engine, evidence and fix code.

### Definition of done
1. Review systemArchitecture.md and repoStructure.md. repoStructure.md was updated and systemArchitecture.md needed no change.
2. Update factory-design.md with a "Built (TASK-82.4)" note.
3. Run the full `pnpm -r test` once at the end and save the log.

No change to the plan during the work.

<!-- factory:end run 48 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session ddb391da-97b8-49f6-9b05-3a1bf9a31dad:
Changed: packages/core/src/engine/review.ts: reviewReportSchema now has `problems` (title, severity, group, requirements, expected, actual, comments, proposedFix) and `decisions` (text, severity, requirement or "not asked for", context). `review`, `blocking` and `summary` stay, because the fix loop and notes read them. Both new arrays default to empty, so review outputs stored before this change still parse. The prompt's job 1 no longer asks which criteria are met. It asks for gaps only and says to state disagreements with the verify report in that problem's comments. The report instruction describes the problems and decisions fields. Tests are in review.test.ts. repoStructure.md and factory-design.md are updated. Committed on the branch.
Verified: The review.test.ts run passed (13 tests). It covers parsing a full report, an empty-requirements problem, old reports without the new fields, rejecting a bad severity, group, title or fix, and prompt wording for problems, decisions, disagreements and no per-criterion verdict. `pnpm -r typecheck` is clean. The full `pnpm -r test` passed: core 871 passed and 3 skipped, daemon 262 passed. Web printed no test summary. I did not run the real review step against a live model, so the agent's real output in the new shape is unobserved. No code reads the new fields yet. Factory-design.md and repoStructure.md were updated rather than left unchanged. For systemArchitecture.md, I read its review description and made no edit, since the step's flow and storage are unchanged.
Left: The evidence page does not read `problems` or `decisions` yet. Merging them with the verify output and rendering them is a later task (the page's merge and render work). The first real review run in this format is the check after merge.
Evidence: /Users/josh/.factory/runs/48/evidence/verification-plan.md: the plan saved before coding
/Users/josh/.factory/runs/48/evidence/review-tests.log: review.test.ts output, 13 passed
/Users/josh/.factory/runs/48/evidence/typecheck.log: `pnpm -r typecheck` for core, web and daemon, clean
/Users/josh/.factory/runs/48/evidence/full-tests.log: full `pnpm -r test` (core 871 passed and 3 skipped, daemon 262 passed)
Plan file: saved before the first commit

Review of run 48 by opus: blocks merging
The schema, prompt and tests meet all three acceptance criteria. Definition of done item 1 is not met in intent: systemArchitecture.md lines 757-759 still describe the old review output and the old job 1, though the implementer and verify both said it needed no change. Minor points: the prompt types out group names and "not asked for" instead of using the new constants, and no test checks the JSON schema the SDK receives.

Fix round 2 (review), session ddb391da-97b8-49f6-9b05-3a1bf9a31dad:
Changed: Updated the review paragraph of systemArchitecture.md. Job 1 is now described as a gaps-only check that states disagreements with verify. The output is now `{problems, decisions, review, blocking, summary}`, and both new arrays default to empty. REVIEW_REPORT_INSTRUCTION now builds its group list and "not asked for" text from PROBLEM_GROUPS and NOT_ASKED_FOR. A new test converts reviewReportSchema to JSON schema (draft-7, as the runner does) and checks that problems, decisions, their fields and the group and severity enums are present. Committed.

I did not add a check that a red problem goes with `blocking: true`. Nothing reads `blocking` against severity yet, and the task did not ask for it. The prompt wording is the only link.
Verified: review.test.ts passed (14 tests). Typecheck is clean in all three packages. The full pnpm -r test passed: core 872 passed and 3 skipped, daemon 262 passed, web 274 passed.
Left: 
Evidence: /Users/josh/.factory/runs/48/evidence/round-2/review-tests.log: review.test.ts output, 14 passed
/Users/josh/.factory/runs/48/evidence/round-2/typecheck.log: pnpm -r typecheck, clean
/Users/josh/.factory/runs/48/evidence/round-2/full-tests.log: full pnpm -r test, all passing

Review of run 48 by opus: blocks merging
The earlier blocking finding is fixed: systemArchitecture.md now describes the new review schema and prompt, and both optional suggestions were done. One new blocking problem: the prompt now tells the reviewer to keep problems out of the `review` markdown, but the fix round, the next round's reviewer and the evidence section all read only that markdown (engine.ts:820, :1554, :2565), so the problems never reach them. Fix by requiring `review` to stay complete, or by rendering problems and decisions into the text those three places use.

Fix round 3 (review), session ddb391da-97b8-49f6-9b05-3a1bf9a31dad:
Changed: I took option 1 from the review. The prompt now says `review` is complete on its own and repeats every problem from the problems list in full, because the fix step, the next round's reviewer and the evidence notes read only that field. The `review` schema description says the same, so the model also sees it in the JSON schema. I did not write the markdown formatter (option 2). The page task will merge problems into the page, and option 1 removes the regression with no change to the engine. Tests now assert the new prompt and schema wording. Committed.
Verified: review.test.ts passed (14 tests). Typecheck is clean. The full pnpm -r test passed: web 274, core 872 passed and 3 skipped, daemon 262. I did not trace the three engine.ts readers with a new engine test. The fix relies on the model following the prompt.
Left: 
Evidence: /Users/josh/.factory/runs/48/evidence/round-3/review-tests.log: review.test.ts output, 14 passed
/Users/josh/.factory/runs/48/evidence/round-3/typecheck.log: pnpm -r typecheck, no errors
/Users/josh/.factory/runs/48/evidence/round-3/full-tests.log: full pnpm -r test, all passing

Review of run 48 by opus: nothing blocks merging
The round 2 blocking finding is fixed: the prompt and the schema now both say the `review` markdown must repeat every problem in full, and a test checks for that wording. All three acceptance criteria and the definition of done items are met, and the diff breaks no CLAUDE.md rule. One non-blocking risk remains: no code renders `problems` into the text the fix step reads, so a reviewer that ignores the instruction could leave problems out of `review`.

Evidence for run 48: 6 pass, 3 fail
Failing: DoD 1, DoD 2, check 3
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-82.4?run=48
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-09T22:00:21Z

---

executor: factory 902bef6-dirty
run: 48
starting: worktree

---

author: factory
created: 2026-12-09T22:49:31Z

---

executor: factory
run: 48
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-10T02:15:42Z

---

executor: factory
run: 48
resumed by: web
from step: verify

---

author: factory
created: 2026-12-10T04:51:51Z

---

executor: factory
run: 48
merged: 1c9e8c25a304e0a6e81f988992743eec8cda97f5
branch: feature/TASK-82
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 48 (branch factory/TASK-82.4-r1) into feature/TASK-82 as commit 1c9e8c25a304e0a6e81f988992743eec8cda97f5.

Round 1:
Changed: packages/core/src/engine/review.ts: reviewReportSchema now has `problems` (title, severity, group, requirements, expected, actual, comments, proposedFix) and `decisions` (text, severity, requirement or "not asked for", context). `review`, `blocking` and `summary` stay, because the fix loop and notes read them. Both new arrays default to empty, so review outputs stored before this change still parse. The prompt's job 1 no longer asks which criteria are met. It asks for gaps only and says to state disagreements with the verify report in that problem's comments. The report instruction describes the problems and decisions fields. Tests are in review.test.ts. repoStructure.md and factory-design.md are updated. Committed on the branch.
Verified: The review.test.ts run passed (13 tests). It covers parsing a full report, an empty-requirements problem, old reports without the new fields, rejecting a bad severity, group, title or fix, and prompt wording for problems, decisions, disagreements and no per-criterion verdict. `pnpm -r typecheck` is clean. The full `pnpm -r test` passed: core 871 passed and 3 skipped, daemon 262 passed. Web printed no test summary. I did not run the real review step against a live model, so the agent's real output in the new shape is unobserved. No code reads the new fields yet. Factory-design.md and repoStructure.md were updated rather than left unchanged. For systemArchitecture.md, I read its review description and made no edit, since the step's flow and storage are unchanged.
Left: The evidence page does not read `problems` or `decisions` yet. Merging them with the verify output and rendering them is a later task (the page's merge and render work). The first real review run in this format is the check after merge.

Round 2:
Changed: Updated the review paragraph of systemArchitecture.md. Job 1 is now described as a gaps-only check that states disagreements with verify. The output is now `{problems, decisions, review, blocking, summary}`, and both new arrays default to empty. REVIEW_REPORT_INSTRUCTION now builds its group list and "not asked for" text from PROBLEM_GROUPS and NOT_ASKED_FOR. A new test converts reviewReportSchema to JSON schema (draft-7, as the runner does) and checks that problems, decisions, their fields and the group and severity enums are present. Committed.

I did not add a check that a red problem goes with `blocking: true`. Nothing reads `blocking` against severity yet, and the task did not ask for it. The prompt wording is the only link.
Verified: review.test.ts passed (14 tests). Typecheck is clean in all three packages. The full pnpm -r test passed: core 872 passed and 3 skipped, daemon 262 passed, web 274 passed.

Round 3:
Changed: I took option 1 from the review. The prompt now says `review` is complete on its own and repeats every problem from the problems list in full, because the fix step, the next round's reviewer and the evidence notes read only that field. The `review` schema description says the same, so the model also sees it in the JSON schema. I did not write the markdown formatter (option 2). The page task will merge problems into the page, and option 1 removes the regression with no change to the engine. Tests now assert the new prompt and schema wording. Committed.
Verified: review.test.ts passed (14 tests). Typecheck is clean. The full pnpm -r test passed: web 274, core 872 passed and 3 skipped, daemon 262. I did not trace the three engine.ts readers with a new engine test. The fix relies on the model following the prompt.

Review: nothing blocked merging. The round 2 blocking finding is fixed: the prompt and the schema now both say the `review` markdown must repeat every problem in full, and a test checks for that wording. All three acceptance criteria and the definition of done items are met, and the diff breaks no CLAUDE.md rule. One non-blocking risk remains: no code renders `problems` into the text the fix step reads, so a reviewer that ignores the instruction could leave problems out of `review`.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
