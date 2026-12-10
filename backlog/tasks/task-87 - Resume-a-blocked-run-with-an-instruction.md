---
id: TASK-87
title: Resume a blocked run with an instruction
status: To Do
assignee: []
created_date: '2026-12-09T20:39:32Z'
labels:
  - engine
  - web
dependencies:
  - TASK-59
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - packages/web/src/components/BlockedActions.tsx
ordinal: 87000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Resume reruns the blocked step in its worktree and only accepts more turns, minutes or budget. When the blocked step is an agent session that ran out of turns or time, the operator often knows what it should do next but cannot tell it. When the blocked step runs no agent (the verify test rerun, sync), resuming reruns the same command and fails again unless something changed. An optional instruction on Resume covers both cases. For steps with no agent this overlaps with sending back a blocked run; Resume keeps the run in its current round while send back starts a new one.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Resume takes an optional instruction text, stored on the resume record with the actor and limits
- [ ] #2 When the blocked step is an agent session, the resumed session gets the instruction as its resume note, in place of or added to the default note
- [ ] #3 When the blocked step runs no agent, an instruction makes factory run a fix step on it (resuming the latest implement or fix session) before it reruns the blocked step; a Resume without an instruction behaves as it does today
- [ ] #4 The instruction is posted as a comment on the task
- [ ] #5 POST /api/runs/:id/resume and the web Resume form accept the instruction; an empty instruction counts as none
- [ ] #6 Tests cover agent-step resume with an instruction, non-agent-step resume with an instruction, resume without one, and the route and form
- [ ] #7 factory-design.md and systemArchitecture.md describe the instruction
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
