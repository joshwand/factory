---
id: TASK-10
title: 'Engine v1: run state machine and persistence'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T08:57:18Z'
labels:
  - m1
  - engine
dependencies:
  - TASK-6
  - TASK-7
  - TASK-8
  - TASK-9
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First engine slice: a queued run moves through its states with every transition persisted before acting. Uses a fake runner so it can be built and tested before real sessions (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A queued run moves through claimed, worktree, implement and awaiting-human, persisting each transition before acting
- [ ] #2 Claim sets the active status and adds the executor/run/starting comment through the backlog adapter
- [ ] #3 Errors and limit hits move the run to blocked with a task comment
- [ ] #4 Tests with the fake runner cover the happy path, an error, a limit hit and an interrupted step
- [ ] #5 Until the run queue task lands, the engine runs one run at a time
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T08:57:18Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent in an isolated worktree
session: 5ca0e008-77c9-4fa3-a846-6c49fcb7aae3
starting: user approved parallel batch TASK-10/25/28/32 2026-11-28

---
<!-- COMMENTS:END -->
