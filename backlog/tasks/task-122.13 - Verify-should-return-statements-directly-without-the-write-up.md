---
id: TASK-122.13
title: Verify should return statements directly, without the write-up
status: To Do
assignee: []
created_date: '2026-12-14T01:14:37Z'
updated_date: '2026-12-14T01:47:44Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.3
  - TASK-122.6
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 130000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verify writes its findings twice: structured entries and a `writeUp` that repeats 65 to 90% of them. What only the write-up says (how the app was driven, run-wide caveats, issues no requirement covers, what was not captured) has no structured place, and in run 78 one invalid entry discarded the whole report. The write-up stops being requested last, once nothing reads it. See 'How today's output maps', 'Left to prompt guidance' and build step 7 in the design. TASK-110 points verify at the previous round's write-up on disk and has to agree with this change.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Verify's output is a short summary plus a list of statements: a verdict by id for each should, with choices, problems and notes; it has no `writeUp`
- [ ] #2 Factory checks each statement separately: an invalid one is rejected with its reason shown on the page, and the others are kept
- [ ] #3 A should with no verdict shows as not reported
- [ ] #4 The verify prompt asks for notes on how the app was exercised, what the repo's guidance lacks, run-wide caveats and what was not captured, and for a problem (not a note) for an issue it saw that no requirement covers
- [ ] #5 The test rerun is a verdict on the test-command should with the transcript as proof and the command, exit code and failing tests as data; the base comparison and the automatic fix round for a failing rerun work as before
- [ ] #6 The review prompt gets verify's statements from the current round in place of the write-up; verify's verdicts and notes from earlier rounds are not included
- [ ] #7 The collapsed block of the evidence page shows verify's notes and no longer has a Verify write-up section or the duplicate Results table
- [ ] #8 Runs stored with a write-up still display it
- [ ] #9 For one task run before and after this change in a scratch factoryd, every kind of content in the old write-up is found in a statement on the new page; the comparison is saved as evidence
- [ ] #10 Tests cover per-statement rejection, a missing verdict and the test rerun
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
