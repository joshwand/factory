---
id: TASK-26
title: 'Engine: worktree preparation and the implement step'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:41:24Z'
updated_date: '2026-11-28T09:08:16Z'
labels:
  - m1
  - engine
dependencies:
  - TASK-10
  - TASK-25
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 26000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Second engine slice: real sessions. A fresh worktree has no dependencies or untracked config, so it must be prepared before the agent runs, then the implement session runs with the task content (design sections 4 and 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After the worktree is created, configured files are copied from the main checkout and setup commands run in the worktree, with output recorded; a failing setup blocks the run
- [ ] #2 Implement prompt includes description, acceptance criteria, definition of done and references; the agent's structured summary is appended to notes prefixed with the session id
- [ ] #3 Until verify and review exist, a finished implement step moves the task to the review status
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
created: 2026-11-28T09:08:16Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagents in isolated worktrees (brief A engine, brief B factoryd wiring)
session: 5ca0e008-77c9-4fa3-a846-6c49fcb7aae3
starting: user approved TASK-26 as two sequential briefs 2026-11-28

---
<!-- COMMENTS:END -->
