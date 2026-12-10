---
id: TASK-95
title: Core concurrency test times out under machine load
status: To Do
assignee: []
created_date: '2026-12-10T03:30:26Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/concurrency.test.ts
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In TASK-88 run 50 (~/.factory/runs/50/evidence/verify-full-test.log), packages/core/src/engine/concurrency.test.ts "caps runs in flight at the global limit and starts the waiting run when one finishes" failed with "Test timed out in 5000ms" after 5.6s, while the machine load average was about 12. It passed on the next two full runs. Nobody traced whether the test is slow by design, waits on real time, or exposes a scheduling bug in RunEngine.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The cause of the timeout is identified and recorded in the task notes
- [ ] #2 The fix addresses that cause rather than only raising the timeout; if a longer timeout is the right fix, the notes say why
- [ ] #3 The test passes 20 runs in a row while the full core suite runs in parallel
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
