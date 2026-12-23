---
id: TASK-121.4
title: Run history should show what happened between steps
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-23T03:00:45Z'
updated_date: '2026-12-23 03:57'
labels:
  - web
  - daemon
dependencies:
  - TASK-121.3
references:
  - _memory/knowledgeBase/requirements/run-history/README.md
documentation:
  - _memory/knowledgeBase/requirements/run-history/mockup.html
  - _memory/knowledgeBase/requirements/run-history/screenshots/v6-3-blocked.png
  - _memory/knowledgeBase/requirements/run-history/screenshots/v6-4-question.png
  - >-
    _memory/knowledgeBase/requirements/run-history/screenshots/v6-5-merge-refused.png
  - _memory/knowledgeBase/requirements/run-history/screenshots/v6-6-merged.png
parent_task_id: TASK-121
ordinal: 116100
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Today:** to work out why a run paused, you compare times across the Steps, Questions and Decisions sections.

**After this:** the run history tells it in order. Between the steps there are rows for what else happened, such as "Blocked at verify, wall-clock limit reached (for 1h 03m)", a question with your reply, or your approval. The Questions history and Decisions sections go away, because everything in them is in the history.

An unanswered question keeps its reply form where it is today. The mockups are the `v6-3-blocked.png`, `v6-4-question.png`, `v6-5-merge-refused.png` and `v6-6-merged.png` screenshots.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A block shows as a row with the step it happened at, the reason and how long it lasted, or "still blocked"
- [ ] #2 An abort shows as a row with who aborted the run and during which step
- [ ] #3 A question shows as a row with the operator's reply, or as unanswered
- [ ] #4 Plan send-backs and plan approval show as rows, including the send-back comment
- [ ] #5 Each wait for the operator shows as a row with how long it lasted
- [ ] #6 Approvals, merges and merge refusals show as rows, and a refusal gives its reason
- [ ] #7 Setup results show as a row
- [ ] #8 Rows appear in time order among the steps of the round they happened in
- [ ] #9 The Questions history and Decisions sections are gone, everything they showed is in the run history, and an open question can still be answered from the page
- [ ] #10 The evidence shows the page before and after for a run that blocked and was resumed and for a run with an answered question, plus a refused merge and a merged run
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 Technical: labels for the new rows come from the same constant table as the round labels
- [ ] #5 Technical: tests cover each kind of row, and a blocked round with resumes
- [ ] #6 Technical: docs/web-app.md no longer lists the Questions history and Decisions sections, and describes the rows
<!-- DOD:END -->
