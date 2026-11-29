---
id: TASK-31
title: 'Engine: approve, send back and abort'
status: To Do
assignee: []
created_date: '2026-11-28T06:41:37Z'
updated_date: '2026-11-29T03:28:07Z'
labels:
  - m3
  - engine
dependencies:
  - TASK-13
  - TASK-14
  - TASK-30
  - TASK-33
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The engine side of the human decision: merge and finish, rerun with the human's comment, or stop (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Approve merges using the decided merge strategy, sets the task done with a final summary and removes the worktree; a refused merge is reported and leaves the run awaiting the human
- [ ] #2 Send back records the comment as a decision and starts a fix round with it
- [ ] #3 Abort stops any running session, marks the run aborted and comments on the task
- [ ] #4 Every decision is recorded with its time so human wait time is measurable
- [ ] #5 Demonstrated end to end on a scratch repo
- [ ] #6 Approve checks in the task the acceptance criteria and DoD items the evidence shows as passed
- [ ] #7 A reply to an agent question resumes the asking session through the same path as the TASK-33 CLI command
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
