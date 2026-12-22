---
id: TASK-122.11
title: >-
  A send-back should accept requirement changes and write them to the task, and
  be refused when the task write is held or fails
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:37Z'
updated_date: '2026-12-14T02:49:23Z'
labels:
  - engine
dependencies:
  - TASK-122.7
  - TASK-122.9
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 128000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A requirement the operator states in a send-back is free text today. In run 72 round 3 the operator added one ('approving the new ACs should commit those changes to their canonical home'), and the next four rounds each listed that work as a decision the task did not ask for. Backlog stays the canonical list, so the change has to reach the task, and the user chose to refuse the send-back when that write cannot be made so the run and the task cannot disagree (2026-12-13). Factory does not read requirements out of free text. See 'Operator changes to requirements and the task file' in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The send-back API and `factory` CLI accept requirement changes with the comment: add an acceptance criterion or Definition of Done item, change the text of one, split one into several, withdraw one
- [ ] #2 Each change is one line of text; empty text, several lines, or text identical to an existing item is refused with the reason
- [ ] #3 Factory writes the changes to the task and records them as the operator's shoulds: a change or split replaces the old should, a withdrawal removes the item from the task
- [ ] #4 When the task write is held or fails, the send-back is refused with the reason, no statement is recorded and no round starts
- [ ] #5 The next round's verify judges the changed list, and a new requirement has a Coverage row
- [ ] #6 Later rounds' review does not list work a new requirement asked for as not asked for
- [ ] #7 Task files are written in the project's main checkout, whatever branch the run targets
- [ ] #8 Tests cover each kind of change, each refusal, and a held and a failed write
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
