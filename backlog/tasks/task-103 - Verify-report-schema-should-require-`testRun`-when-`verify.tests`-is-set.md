---
id: TASK-103
title: Verify report schema should require `testRun` when `verify.tests` is set
status: To Do
assignee: []
created_date: '2026-12-10T16:08:39Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/verify-report.ts
  - packages/core/src/engine/prompt.ts
  - packages/core/src/engine/engine.ts
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Run 58 (TASK-66) blocked after a successful $0.40 verify session because the report had no `testRun`. The agent had run `pnpm -r test`, which passed, and cited `v/pnpm-test.log` under a definition-of-done item, but it left out the separate `testRun` object. The verify prompt (`packages/core/src/engine/prompt.ts`) asks for `testRun`, yet the report schema in `packages/core/src/engine/verify-report.ts` marks it `.optional()`, so the structured output accepted the report. Factory only finds the gap afterwards in `engine.ts` (`VERIFY_BLOCK.testRunMissing`) and blocks the run, so the operator has to resume the run and pay for another session.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When the project configures `verify.tests`, the verify session's output schema rejects a report without `testRun`, so the agent must supply it before the session ends
- [ ] #2 When the project configures no `verify.tests`, a report without `testRun` is still accepted
- [ ] #3 The engine check that blocks on a missing `testRun` stays as a backstop
- [ ] #4 Tests cover both the configured and unconfigured cases
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
