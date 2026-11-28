---
id: TASK-6
title: Git worktree manager
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:23:35Z'
labels:
  - m1
  - git
dependencies:
  - TASK-1
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Each run works in its own linked worktree outside the project repo so vsagent groups its sessions under the project and the main checkout stays untouched (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Creates branch factory/<task-id>-r<n> from the base branch as a linked worktree under FACTORY_HOME/worktrees/<project-slug>/
- [ ] #2 Produces the diff of a run branch against its merge base, as unified text and per-file stats
- [ ] #3 Removes the worktree and branch
- [ ] #4 Tests against temporary repos cover create, diff, clean merge, refused merge, conflicting merge and removal
- [ ] #5 All git and backlog CLI operations against a project's main checkout go through one per-project mutex
- [ ] #6 factory worktrees prune removes worktrees and branches of aborted or blocked runs older than a configured age
- [ ] #7 Merges are built in a temporary worktree of base and the main checkout is fast-forwarded only when it is clean and on base; factory never switches the main checkout's branch
- [ ] #8 A main checkout on a branch other than base is reported as a project warning
- [ ] #9 A merge conflict aborts the temporary merge, leaves the main checkout untouched and is reported
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Scope note: TASK-6 implements prune as a core function; the factory worktrees prune CLI command is wired in TASK-9. The per-project mutex is the shared KeyedMutex in packages/core/src/util/keyed-mutex.ts (a1efbea).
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
