---
id: TASK-11
title: Commands verifier
status: To Do
assignee: []
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T06:41:37Z'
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
