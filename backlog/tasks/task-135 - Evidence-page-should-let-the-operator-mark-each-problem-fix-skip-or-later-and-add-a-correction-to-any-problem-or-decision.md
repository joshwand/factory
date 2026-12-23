---
id: TASK-135
title: >-
  Evidence page should let the operator mark each problem fix, skip or later,
  and add a correction to any problem or decision
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-21T07:10:33Z'
updated_date: '2026-12-23T08:11:20Z'
labels:
  - web
  - engine
  - evidence
dependencies:
  - TASK-122.7
  - TASK-122.5
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
type: feature
ordinal: 144000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A send-back today is one free-text comment, and a fix round the operator starts gets every open problem addressed to fix (TASK-122.3, criterion 6). The operator cannot say which problems to fix now, which to leave for this run, and which belong in a separate task, and has to describe in prose which problem or agent decision a correction is about. The run-statements design (section "Fix rounds and send-backs") plans page controls that write operator statements against item ids, so the engine does not need a new input format for them.

The user chose these meanings (2026-12-20): a problem marked fix goes to the next fix round; a problem marked skip stays open, is not sent to that fix round, and still appears in later prompts and on the page; a problem marked later leaves the run and becomes a Backlog follow-up task as soon as the operator submits the send-back or Approve, so the task exists even if the run is later aborted (user, 2026-12-21). Check-after-merge follow-ups (TASK-82.7) are created at merge close-out instead; later problems should reuse the Backlog adapter's createTask, the dependency link on the run's task and the per-item event that prevents duplicates, rather than a second way of creating tasks.

Diff-line and frame comments stay in TASK-37. Requirement changes from the page are TASK-122.12.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 On the page of a run awaiting the operator, each open problem has a choice of fix, skip or later; a problem whose next is fix starts on fix, and any other problem starts on skip
- [ ] #2 A send-back gives the fix agent the problems marked fix, the operator corrections and the general comment, and does not give it the problems marked skip or later
- [ ] #3 A problem marked skip stays open with its id and is listed in the next round prompts and on the evidence page as an open problem does today
- [ ] #4 A problem marked later is changed to next later by an operator statement that replaces it (TASK-122.7), is not sent to any later fix round, and shows on the page as deferred with the id of its follow-up task
- [ ] #5 Submitting a send-back or Approve creates one Backlog follow-up task per problem marked later, with the problem text and statement id in the description and a dependency on the run task, and commits the task file; the task stays if the run is later aborted, and a retried or repeated submit does not create a second task for the same problem
- [ ] #6 If creating a follow-up task fails, the send-back or Approve is refused with the error and the problem keeps its earlier choice
- [ ] #7 The Approve form offers later on open problems too, so the operator can approve and defer an open problem instead of closing it as approved with it open
- [ ] #8 Each problem and each agent decision on the page has a correction field; text entered there is stored as an operator statement that replies to that item by id, and the fix agent receives it with the item id
- [ ] #9 On an agent decision the operator can accept it, which closes it, or overrule it with correction text, which closes the decision and sends the correction to the fix round
- [ ] #10 A send-back with no problem marked fix, no correction and no general comment is refused with a message that says what is missing
- [ ] #11 The send-back API and the factory CLI accept the same per-item choices and corrections as the page
- [ ] #12 Tests cover each choice, a correction on a problem and on a decision, an overrule, the refused empty send-back, a later problem creating its task at send-back and at Approve, a failed create, and no duplicate on retry
- [ ] #13 A live run in a scratch factoryd (verify-factory skill) shows a send-back with one problem on fix, one on skip, one on later and a correction on a decision; the follow-up task exists right after the send-back, and the next round prompt and page match
- [ ] #14 run-statements.md records the fix, skip and later meanings and the decision accept and overrule controls as built
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T08:11:20Z

---

executor: factory
run: 127
aborted by: web
session stopped in state: plan

---
<!-- COMMENTS:END -->
