---
id: TASK-85
title: A failing verify test rerun should start an automatic fix round
status: To Do
assignee: []
created_date: '2026-12-09T20:39:18Z'
updated_date: '2026-12-10T04:12:21Z'
labels:
  - engine
  - verify
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - packages/core/src/engine/fix.ts
ordinal: 85000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When the verify step reruns the test suite and it fails, factory blocks the run and waits for a human (factory-design.md, verify; recorded as a user decision on 2026-12-01). The user has changed that decision: a failed test rerun should go back to the implementer with the failure to fix, the same way a blocking review does, instead of stopping the run. Run TASK-82.3-r1 sat blocked on a `pnpm -r test` exit code 1 that an agent could have acted on. Other verify blocks (the worktree changed during verify, no documented way to drive the app) stay blocks. TASK-82.2 reruns failing tests on base, which tells a failure the branch caused apart from one already on base.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When the verify test rerun exits non-zero, the engine starts a fix round with a new fix source `verify` instead of blocking the run; the round runs fix, sync, verify, review and evidence
- [ ] #2 The fix text gives the test command, its exit code, the failing test names and the relevant output excerpt, and the path of the full saved log in the run folder
- [ ] #3 Verify rounds count toward `review.maxFixRounds` together with review rounds; once no automatic rounds remain, a failing rerun blocks the run as it does today, and the block reason says the tests still fail after N fix rounds
- [ ] #4 Worktree-changed and missing-guidance verify blocks still block the run and start no fix round
- [ ] #5 The fix round summary goes to the task notes like other fix rounds, and the run page shows the round as started by a failed verify
- [ ] #6 Tests in packages/core cover the fix round start, the round cap, the block after the last round and the blocks that do not start a round
- [ ] #7 factory-design.md (verify, fix and Rounds sections) and systemArchitecture.md describe the new behavior and record that it replaces the 2026-12-01 decision
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
