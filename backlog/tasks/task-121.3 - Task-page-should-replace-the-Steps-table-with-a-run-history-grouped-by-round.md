---
id: TASK-121.3
title: Task page should replace the Steps table with a run history grouped by round
status: To Do
assignee:
  - '@factory'
created_date: '2026-12-12T06:57:15Z'
updated_date: '2026-12-13T07:06:25Z'
labels:
  - web
dependencies:
  - TASK-121.2
  - TASK-119
references:
  - _memory/knowledgeBase/requirements/run-history/README.md
documentation:
  - _memory/knowledgeBase/requirements/run-history/mockup.html
parent_task_id: TASK-121
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Steps table is a flat list, so a fix round looks like one more row and the reason for it is not on the page. The operator reviewed mockups (`_memory/knowledgeBase/requirements/run-history/`: README, `mockup.html`, screenshots) and agreed this design:

- Placement: directly under the Run section. It replaces the Steps, Questions history and Decisions sections, whose contents all appear in the history.
- What matters depends on the run status. When the run waits for the operator (review, question, refused merge) or has finished, the history folds into one line so the evidence comes first. When the run is working or blocked, the history is open, because then it explains a run that is taking a while or is stuck.
- Rounds are listed newest first; steps inside a round oldest first.
- A collapsed round shows "Round N: purpose", a cause chip with a text label saying who started it (Automatic or You; send-backs numbered "sent back #2"), a one-line why, start time, agent time and cost.
- An open round shows a reason panel (who and when, then the review summary with the full review behind a toggle, the operator's comment quoted, the conflicted files or the failing tests), then its steps. Between the steps go rows for setup results, plan send-back and approval, waits for the operator, blocks with reason and duration, aborts, questions and replies, approvals, merges and merge refusals.
- The run status appears once, as TASK-119's pill in the Run section. The history has no free-text "Now:" or "Ended:" lines; with newest rounds first, the round above already says why a round ended.
- The glossary of run, round and step goes in the docs (TASK-121.2), not on the page.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The Steps, Questions history and Decisions sections are gone from the task page, and a Run history section sits directly under the Run section
- [ ] #2 Every field the Steps table showed is in the history: step number, role, state, model, start time, duration (live while running), turns, cost, error or non-success exit, who resumed it with what limits, and a transcript link (session id on hover only)
- [ ] #3 Rounds are listed newest first and steps inside a round oldest first
- [ ] #4 Each round after round 1 shows who started it (Automatic or You, with web or CLI) and why: the review summary with the full review on demand, the send-back comment, the conflicted files or the failing tests
- [ ] #5 The history folds into one line unless the run status is working or blocked, and the operator can open or fold it
- [ ] #6 A running step shows a spinner and live elapsed time, a review step shows blocking or passed, and a refused merge step shows its reason
- [ ] #7 Labels come from one constant table keyed by the API's round and status fields; no component builds wording from run state
- [ ] #8 Each cause is told apart by a text label as well as its colour, and on a 390 px wide window the history needs no horizontal scrolling
- [ ] #9 Web tests cover a run with only round 1, each round source, folded and open by status, and a blocked round with resumes
- [ ] #10 verify-factory screenshots show the task page for a working run, a run awaiting review and a run with a send-back round
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
