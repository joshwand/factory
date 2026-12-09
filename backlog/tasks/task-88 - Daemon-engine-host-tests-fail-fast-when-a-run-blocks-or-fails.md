---
id: TASK-88
title: Daemon engine-host tests fail fast when a run blocks or fails
status: To Do
assignee: []
created_date: '2026-12-09T21:53:29Z'
labels: []
dependencies: []
references:
  - packages/daemon/src/engine-host.test.ts
ordinal: 88000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In packages/daemon/src/engine-host.test.ts, `waitFor` polls a predicate every 50ms until it holds or 30s pass. When a run goes to `blocked` or `failed` instead of the state a test expects, each test sits out the full 30s and then reports only "condition not met in time". In the TASK-82.3 implement session (run 47), a missing CLAUDE.md in the scratch repo fixture blocked verify, and 8 tests timed out this way: the daemon suite took 252s instead of 23s, and the failures did not say the run was blocked or why.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A test waiting for a run state fails within about a second once that run reaches `blocked` or `failed`, instead of waiting out the timeout
- [ ] #2 The failure message names the run id, the state it reached, and its block or failure reason
- [ ] #3 Tests that deliberately drive a run to `blocked` or `failed` still pass
- [ ] #4 Daemon suite time with all tests passing stays about the same (around 23s)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
