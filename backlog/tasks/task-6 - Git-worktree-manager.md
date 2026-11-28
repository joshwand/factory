---
id: TASK-6
title: Git worktree manager
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-28T07:30:51Z'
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
- [x] #1 Creates branch factory/<task-id>-r<n> from the base branch as a linked worktree under FACTORY_HOME/worktrees/<project-slug>/
- [x] #2 Produces the diff of a run branch against its merge base, as unified text and per-file stats
- [x] #3 Removes the worktree and branch
- [x] #4 Tests against temporary repos cover create, diff, clean merge, refused merge, conflicting merge and removal
- [x] #5 All git and backlog CLI operations against a project's main checkout go through one per-project mutex
- [ ] #6 factory worktrees prune removes worktrees and branches of aborted or blocked runs older than a configured age
- [x] #7 Merges are built in a temporary worktree of base and the main checkout is fast-forwarded only when it is clean and on base; factory never switches the main checkout's branch
- [ ] #8 A main checkout on a branch other than base is reported as a project warning
- [x] #9 A merge conflict aborts the temporary merge, leaves the main checkout untouched and is reported
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Scope note: TASK-6 implements prune as a core function; the factory worktrees prune CLI command is wired in TASK-9. The per-project mutex is the shared KeyedMutex in packages/core/src/util/keyed-mutex.ts (a1efbea).

[301b3d17-c2f8-4862-b67e-c7e7e545eb42] Sonnet subagent, branch worktree-agent-a3e24e48696009d64 (9340ef4), merged as bc0e0c4. Verified on main: core 42 tests pass (git 11), build and typecheck clean. Orchestrator checked that the merged path deletes the pending-merge ref.
Additions beyond design: refs/factory/pending-merge/<branch> keeps a waiting merge commit reachable (design section 6 updated); waiting reason untracked-overwrite.
Open: AC5 until the backlog adapter (TASK-5) uses the same mutex key (realpath via checkoutKey); AC6 prune function exists, CLI wiring is TASK-9; AC8 getMainCheckoutStatus exists, the board warning comes with the watcher/web tasks.

[301b3d17-c2f8-4862-b67e-c7e7e545eb42] AC5 closed: the backlog adapter (TASK-5) now keys mainCheckoutMutex by the checkout realpath, the same key as the git module; covered by a symlink-path test in the backlog suite.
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
