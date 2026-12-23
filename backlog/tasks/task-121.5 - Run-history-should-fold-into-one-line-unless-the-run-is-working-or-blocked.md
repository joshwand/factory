---
id: TASK-121.5
title: Run history should fold into one line unless the run is working or blocked
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-23T03:00:46Z'
updated_date: '2026-12-23 03:57'
labels:
  - web
dependencies:
  - TASK-121.4
references:
  - _memory/knowledgeBase/requirements/run-history/README.md
documentation:
  - _memory/knowledgeBase/requirements/run-history/mockup.html
  - >-
    _memory/knowledgeBase/requirements/run-history/screenshots/in-context-TASK-115-under-run.png
  - >-
    _memory/knowledgeBase/requirements/run-history/screenshots/v6-1-review-blocks.png
  - _memory/knowledgeBase/requirements/run-history/screenshots/v6-3-blocked.png
parent_task_id: TASK-121
ordinal: 116200
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Today** (after TASK-121.4): the run history is always open, so on a run with several rounds it pushes the evidence down the page.

**After this:** when the run needs your review or an answer, or has finished, the history folds into one line and the evidence comes first. The line shows the current round, what caused it, a one-line why and the run's totals. When the run is working or blocked the history is open, because then it explains why the run is taking a while or is stuck.

The mockup is the `in-context-TASK-115-under-run.png` screenshot. This is the last part, so it also checks the finished page on a phone-sized window.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The history is folded into one line for every run status except working and blocked, where it is open
- [ ] #2 The folded line shows the current round, its cause, a one-line why, and the run's rounds, steps, agent time and cost
- [ ] #3 The operator can open a folded history and fold an open one
- [ ] #4 On a 390 px wide window the whole history can be read without scrolling sideways
- [ ] #5 Each cause can be told apart by its text label, without relying on colour
- [ ] #6 The run's status appears once on the page, as the pill in the Run section; the history adds no "Now" or "Ended" line
- [ ] #7 The evidence shows a working, blocked, question, merge refused, review blocks, ready and merged run, each beside its mockup where one exists, plus a 390 px wide screenshot
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 Technical: tests cover folded and open for each run status, and opening and folding by hand
- [ ] #5 Technical: docs/web-app.md describes when the history folds, and docs screenshots of the task page are retaken
<!-- DOD:END -->
