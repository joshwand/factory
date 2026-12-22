---
id: TASK-122.14
title: Review should return statements directly, without the markdown review
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:38Z'
updated_date: '2026-12-19T07:30:11Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.5
  - TASK-122.7
  - TASK-122.13
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 131000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The review writes every problem twice, in `problems` and in a markdown `review` that the fix step, the next reviewer and the task notes read. That prose repeats 70 to 75% of the structured entries, and in run 80 it held findings that never reached the Problems section (a hardcoded fallback in `api-routes.ts`). Verify and review also report the same decision separately with different wording and severity (run 80). By this step nothing but the task notes and the page still reads the prose. See 'How today's output maps' and build step 7 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The review's output is a short summary plus a list of statements: problems, choices, verdicts and notes; it has no `review` markdown and no `blocking` flag
- [ ] #2 The review gets verify's choices with their ids and replies to one it agrees or disagrees with instead of restating it, so one choice shows once on the page
- [ ] #3 A disagreement with a verify result is a verdict on verify's verdict, shown under it on the page
- [ ] #4 The review prompt asks for a note for each of its jobs saying what it checked and found fine, and for a problem for every finding, so no finding is only in prose
- [ ] #5 Factory checks each statement separately and keeps the valid ones
- [ ] #6 The task notes for a review that blocks are built from its open red problems
- [ ] #7 The collapsed block of the evidence page no longer has a Review prose section; runs stored with a markdown review still display it
- [ ] #8 For one task run before and after this change in a scratch factoryd, every finding in the old review prose is found in a statement on the new page; the comparison is saved as evidence
- [ ] #9 Tests cover the output schema, a reply to a verify choice, a disagreement verdict and the task notes
- [ ] #10 Statements inspector (TASK-122.16) — Trace a Review attempt from the Verify choices and verdicts it received to its output statements. Follow a disagreement back to the original verdict and show how the result appears in Evidence. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
