---
id: TASK-25
title: Agent guardrails
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:41:24Z'
updated_date: '2026-11-28T09:01:23Z'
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
- [x] #1 After every agent step, git diff of the run branch against base under the backlog folder must be empty; otherwise that path is reverted and the run is flagged
- [x] #2 A PreToolUse hook denies Write and Edit outside the worktree and under its backlog folder, and git push, as an early warning
- [x] #3 The step prompt states that factory owns task status and notes and the agent must not change them
- [x] #4 Tests cover a step that edits a task file and a step that writes outside the worktree
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged to main as 980f1e6 (branch commit 7609ee4); the expected packages/core/src/index.ts conflict with TASK-28 was resolved by keeping both export lines.
Evidence: #1 checkBacklogUntouched, tests for uncommitted edit, untracked add, deletion, committed change (revert commit made, code commits kept) and mixed cases. #2 buildGuardHook, tests deny absolute/relative ../sibling-prefix/symlink outside paths, /etc/hosts, the backlog folder and an unreadable path, deny git push in 8 forms, allow in-worktree writes and benign Bash. #3 buildPromptHeader appends FACTORY_TASK_OWNERSHIP_NOTICE (sdk-runner.test.ts asserts it). #4 guard.test.ts with real git in temp repos.
Review notes: the revert commit uses --no-verify so a project hook cannot block factory restoring task files; it is made in the run worktree only. backlogDir must be passed relative to the worktree; the config loader exposes only backlogConfigPath, so TASK-26 needs to derive it. Wiring into the engine is TASK-26.
DoD: systemArchitecture.md gained a Guard entry, repoStructure.md lists guard/. Design sections 5 and 7 already describe this three-part guard; no design change needed.
Tests on main after merge: core "Test Files  14 passed | 1 skipped (15)" / "Tests  116 passed | 1 skipped (117)"; daemon "Tests  21 passed (21)"; web "Tests  1 passed (1)". Build and typecheck clean.
<!-- SECTION:NOTES:END -->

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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added agent guardrails in packages/core/src/guard/: a post-step check that finds and reverts any change under the backlog folder on the run branch (with a revert commit for committed changes), a PreToolUse hook that denies file edits outside the worktree or under the backlog folder and git push, and a task-ownership notice appended to every step prompt. Covered by tests with real git. Not yet wired into the engine; TASK-26 must pass the fork point as baseRef and derive the worktree-relative backlog folder.
<!-- SECTION:FINAL_SUMMARY:END -->
