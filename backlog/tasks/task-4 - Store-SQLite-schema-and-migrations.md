---
id: TASK-4
title: 'Store: SQLite schema and migrations'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:51Z'
updated_date: '2026-11-28T07:28:21Z'
labels:
  - m1
  - store
dependencies:
  - TASK-1
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The engine must survive restarts and metrics must be queryable across runs, so all state goes in SQLite via node:sqlite (design sections 3, 6 and 10).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Schema for projects, task snapshots, runs, steps, sessions, reviews, review findings, decisions and events, created through numbered migrations
- [x] #2 Typed repository functions for the operations the engine and watcher need; no SQL outside the store module
- [x] #3 Step rows carry the metrics fields from design section 10, including factory version
- [x] #4 Tests run against a temporary database file and cover migration from empty and reopening an existing file
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Sonnet subagent, branch worktree-agent-a12c354abec6b5639 (9624d0d), merged as 4b62f07. Verified on main: core 42 tests pass (store 14), build and typecheck clean.
AC1: sessions are columns on steps (one session per step); "reviews" are a run plus its review_findings and decisions, so no separate tables. Run and step states are free text; open = not done/aborted (TERMINAL_RUN_STATES). Timestamps epoch ms.
DoD: systemArchitecture.md and repoStructure.md updated; no design change needed.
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
SQLite store on node:sqlite with WAL, foreign keys and user_version migrations: projects, task snapshots, runs, steps with session metrics, findings, decisions, events and held writes, behind a typed Store class. 14 tests.
<!-- SECTION:FINAL_SUMMARY:END -->
