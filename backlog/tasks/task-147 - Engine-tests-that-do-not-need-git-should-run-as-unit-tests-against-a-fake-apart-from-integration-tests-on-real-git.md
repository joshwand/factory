---
id: TASK-147
title: >-
  Engine tests that do not need git should run as unit tests against a fake,
  apart from integration tests on real git
status: To Do
assignee: []
created_date: '2026-12-23T06:35:52Z'
updated_date: '2026-12-23T06:39:00Z'
labels: []
dependencies:
  - TASK-89
references:
  - packages/core/src/engine/engine.ts
  - packages/core/src/git/worktrees.ts
  - packages/core/src/git/sync.ts
  - packages/core/src/guard/worktree-snapshot.ts
type: enhancement
ordinal: 150000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every engine test creates a real git repo and runs the real engine on it, because the engine calls git directly. Backlog and the agent sessions already have fakes in these tests; git does not. In TASK-89, 60 review and fix loop tests started about 5,200 git processes, about 87 per test. TASK-89 split the test file so the tests run in parallel, which cut the elapsed time but not the git work, so several factory runs testing at once still overload the machine. Agents also rerun these tests many times while fixing code.

Counted by script on 2026-12-22, over 364 test definitions: 33 run git themselves, 36 use the worktree, repo or branch, and 295 do neither. 295 is an upper limit for unit tests, because some of those rely on git indirectly, for example tests that check a cited part of a diff.

The user chose on 2026-12-22 to put the git calls of the engine behind an interface with a fake, over keeping real git and making it cheaper with a copied template repo and fewer repeated calls. The main risk is a fake that behaves differently from real git. Proposed and not yet confirmed by the user: verify and merge keep running both groups, and only the quick checks agents make while coding are limited to unit tests.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The engine reaches git only through an interface that tests can replace, and its behavior on real git is unchanged
- [ ] #2 Engine tests that do not check git behavior run without starting a git process, and a check fails if one does
- [ ] #3 Tests of merges, conflicts, feature branches, worktrees and diffs keep using real git and are named *.integration.test.ts
- [ ] #4 The same set of tests runs against both the fake and real git, so a difference between them fails a test
- [ ] #5 At least one complete run, from queued to merged, and one fix round are tested on real git
- [ ] #6 One command runs only the unit tests and another only the integration tests, and pnpm test runs both
- [ ] #7 verify.tests in factory.yml still runs both groups
- [ ] #8 The notes list every test that moved to the fake, and no assertion is removed or weakened without approval
- [ ] #9 The notes give the time and git process count for each group before and after, with the machine load
- [ ] #10 The interface decision and the rejected template repo alternative are recorded in factory-design.md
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
created: 2026-12-23T06:39:00Z

---

Confirmed by the user on 2026-12-22: verify and merge keep running both unit and integration tests. Only the quick checks agents make while coding are limited to unit tests.

---
<!-- COMMENTS:END -->
