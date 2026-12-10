---
id: TASK-53
title: Implement should leave no stray files in the worktree
status: To Do
assignee: []
created_date: '2026-12-02T05:31:44Z'
updated_date: '2026-12-10T04:12:21Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-15
ordinal: 47000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In TASK-15's demo run 17 the implementer saved its test logs into the worktree as well as the evidence folder and left them untracked. They do not merge, but they clutter the worktree, become part of verify's baseline, and a later fix round could commit them. Fix: tell the implementer to keep scratch output in the evidence folder, and have factory move any untracked, non-ignored files left after implement into the evidence folder so the worktree is clean before verify (user decision 2026-12-01: move, not block).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The implement prompt says logs and scratch output go only in the evidence folder, never the worktree
- [ ] #2 After a successful implement step, factory moves untracked files in the worktree that .gitignore does not cover into the evidence folder under implement-leftovers/, keeping their relative paths, before verify takes its baseline
- [ ] #3 The task notes list the files that were moved; nothing is noted when none were
- [ ] #4 Tests cover a stray file being moved, a nested stray file, ignored files left alone, and a symlink in the worktree not followed
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #5 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #6 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
