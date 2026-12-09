---
id: TASK-82.4
title: Review reports problems and agent decisions in the evidence page's shape
status: In Progress
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-09T22:03:05Z'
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
- [ ] #1 The review output schema carries problems (title sentence, severity, group, requirements or none, expected, actual, comments, proposed fix) and agent decisions (sentence, severity, requirement or not asked for, context)
- [ ] #2 The review prompt no longer asks for a per-criterion verdict, and asks for disagreements with the verify report to be stated
- [ ] #3 Tests in packages/core cover the schema and prompt
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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
<!-- COMMENTS:END -->
