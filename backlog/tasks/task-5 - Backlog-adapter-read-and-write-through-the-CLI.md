---
id: TASK-5
title: 'Backlog adapter: read and write through the CLI'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:23:35Z'
labels:
  - m1
  - backlog
dependencies:
  - TASK-1
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/backlog-md-facts.md
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Factory is the only writer of task files for tasks it runs, always in the main checkout, and Backlog.md fails colliding edits immediately with no retry (design section 5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Reads task lists and single tasks through backlog --json with BACKLOG_CWD set to the project's main checkout, parsing the schemaVersion 1 envelope with zod
- [ ] #2 Writes status, assignee, comments, appended notes and final summary through backlog task edit
- [ ] #3 A lock-collision failure is retried with bounded backoff; other failures surface as typed errors with CLI stderr
- [ ] #4 Integration tests run the real CLI against a temporary git repo with an initialized backlog, including a simulated lock collision
- [ ] #5 While the main checkout is not on base, writes are held in the store and flushed in order once it is back on base
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Scope note: TASK-5 depends only on TASK-1, so the held-writes queue (AC on off-base main checkout) is built behind a WriteQueue interface with an in-memory implementation; the store-backed implementation is wired when the engine lands.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T07:23:34Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent in an isolated worktree
session: 301b3d17-c2f8-4862-b67e-c7e7e545eb42
starting: user approved parallel m1 batch (TASK-3..6) 2026-11-28

---
<!-- COMMENTS:END -->
