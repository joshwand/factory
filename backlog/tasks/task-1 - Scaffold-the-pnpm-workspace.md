---
id: TASK-1
title: Scaffold the pnpm workspace
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:36:48Z'
updated_date: '2026-11-28T07:11:34Z'
labels:
  - m1
  - scaffold
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The repo is empty. Every later task needs the package layout from design section 11 and a working build and test loop.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 pnpm workspace with packages/core, packages/daemon and packages/web, each building with tsc (web with Vite)
- [ ] #2 vitest runs per package and with pnpm -r test; one trivial test per package passes
- [ ] #3 .gitignore covers node_modules, build output and local state; CLAUDE.md keeps the Backlog.md block and points agents to _memory/basicTruths
- [ ] #4 Initial commit on main contains the scaffold, _memory and backlog
- [ ] #5 A vitest test imports node:sqlite and runs a query, proving the toolchain resolves the builtin
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Delegate scaffold to a Sonnet agent in an isolated worktree (packages core/daemon/web, TS strict, vitest, Vite+React for web, node:sqlite smoke test, .gitignore).
2. Orchestrator reviews, runs build and pnpm -r test on main after merge.
3. Reconcile repoStructure.md and theTechContext.md.
<!-- SECTION:PLAN:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-28T07:11:34Z

---

executor: claude orchestrator (Opus), implementer Sonnet subagent
session: 301b3d17-c2f8-4862-b67e-c7e7e545eb42
starting: user approved start 2026-11-28

---
<!-- COMMENTS:END -->
