---
id: TASK-11
title: Commands verifier
status: To Do
assignee: []
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-29T06:10:30Z'
labels:
  - m2
  - verify
dependencies:
  - TASK-26
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 11000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Factory runs verification itself rather than trusting agents (design section 8). The simplest verifier runs the project's shell commands in the worktree.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Verifier interface producing items with pass/fail/blocked, note and artifact paths
- [ ] #2 commands verifier runs each configured command in the worktree with a timeout, writing bounded output to the run directory
- [ ] #3 Engine runs verifiers after implement and records results
- [ ] #4 Tests cover pass, fail, timeout and large output
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Archived 2026-11-28: the command verifier was dropped from the design. The implementer runs the project's checks and saves their output as evidence (TASK-34), and the project's driver reruns the test suite as a backstop (TASK-15). Dependents TASK-12, TASK-13 and TASK-14 were re-pointed.
<!-- SECTION:NOTES:END -->
