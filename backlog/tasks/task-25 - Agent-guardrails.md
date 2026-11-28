---
id: TASK-25
title: Agent guardrails
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:41:24Z'
updated_date: '2026-11-28T08:57:18Z'
labels:
  - m1
  - runner
dependencies:
  - TASK-7
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 25000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Agents run with bypassPermissions and the project's own CLAUDE.md may tell them to edit Backlog tasks, which would put task-file changes on the run branch and conflict with factory's edits in the main checkout. A command-line hook alone is easy to bypass, so a deterministic check after each step is the real guard (design sections 5 and 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After every agent step, git diff of the run branch against base under the backlog folder must be empty; otherwise that path is reverted and the run is flagged
- [ ] #2 A PreToolUse hook denies Write and Edit outside the worktree and under its backlog folder, and git push, as an early warning
- [ ] #3 The step prompt states that factory owns task status and notes and the agent must not change them
- [ ] #4 Tests cover a step that edits a task file and a step that writes outside the worktree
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
