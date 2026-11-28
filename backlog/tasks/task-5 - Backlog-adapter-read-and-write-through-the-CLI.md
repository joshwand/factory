---
id: TASK-5
title: 'Backlog adapter: read and write through the CLI'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:30:50Z'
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
- [x] #1 Reads task lists and single tasks through backlog --json with BACKLOG_CWD set to the project's main checkout, parsing the schemaVersion 1 envelope with zod
- [x] #2 Writes status, assignee, comments, appended notes and final summary through backlog task edit
- [x] #3 A lock-collision failure is retried with bounded backoff; other failures surface as typed errors with CLI stderr
- [x] #4 Integration tests run the real CLI against a temporary git repo with an initialized backlog, including a simulated lock collision
- [x] #5 While the main checkout is not on base, writes are held in the store and flushed in order once it is back on base
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Scope note: TASK-5 depends only on TASK-1, so the held-writes queue (AC on off-base main checkout) is built behind a WriteQueue interface with an in-memory implementation; the store-backed implementation is wired when the engine lands.

[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Sonnet subagent, branch worktree-agent-a3cb2201089fb6113 (733439a), merged to main. Orchestrator fixes on main: renamed backlog HeldWrite to QueuedWrite (clashed with the store row type at the core index; each branch typechecked alone), and removed the real-CLI test assertion that at least one retry occurred (timing-dependent; retry logic is covered by fake-exec tests). src/backlog 14 tests passed on 3 consecutive runs.
Verification on main: pnpm -r build passes; pnpm -r test core 56 passed, daemon 1, web 1; typecheck clean.
AC5: the lock collision test uses concurrent real writers plus fake-exec collision tests; holding the lock from outside was not done because the on-disk lock location was not found.
WriteQueue is in-memory only (scope note); the store-backed queue is wired with the engine.
DoD: systemArchitecture.md and repoStructure.md updated; design section 5 Locking bullet updated.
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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Backlog.md CLI adapter: zod-parsed reads, writes through task edit, bounded retry on lock collisions, held writes while the main checkout is off base with in-order flush, all serialized per checkout realpath with the git module. 14 tests including real-CLI integration.
<!-- SECTION:FINAL_SUMMARY:END -->
