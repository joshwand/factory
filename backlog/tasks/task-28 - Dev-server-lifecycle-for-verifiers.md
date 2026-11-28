---
id: TASK-28
title: Dev server lifecycle for verifiers
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:41:25Z'
updated_date: '2026-11-28T08:57:18Z'
labels:
  - m2
  - verify
dependencies:
  - TASK-3
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 28000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Browser verification needs the project's dev server running from the worktree on a port that does not collide with the user's own server or other runs (design section 8).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Allocates a free port per run and substitutes it into the configured start command and URL
- [ ] #2 Starts the server from the worktree, waits for the URL with a timeout, and stops its whole process group afterwards
- [ ] #3 Server output is captured into the run directory
- [ ] #4 Tests cover start, readiness timeout and cleanup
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
