---
id: TASK-124
title: >-
  Verify's failing-test name check should ignore terminal color codes in the
  test log
status: Done
assignee:
  - '@claude'
created_date: '2026-12-14T18:53:39Z'
updated_date: '2026-12-20 01:23'
labels: []
dependencies: []
references:
  - packages/core/src/engine/base-tests.ts
ordinal: 133000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Run 89 (TASK-98.1) blocked twice with "failing tests listed in testRun.failures do not appear in the transcript". The verify agent named the failing test correctly, but vitest writes ANSI color codes between the name parts (src/engine-host.test.ts ESC[2m > ESC[22mfactoryd run engine ...), and failuresMissingFrom in packages/core/src/engine/base-tests.ts does a plain substring search on the raw log, so the name never matches.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 failuresMissingFrom finds a test name in a log where vitest put color codes between the name parts
- [ ] #2 A name that is not in the log is still reported missing
- [ ] #3 A test covers the check with a colored vitest FAIL line taken from run 89's round-2 log
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. In failuresMissingFrom, strip terminal control sequences from the transcript with node:util stripVTControlCharacters before the substring search.
2. Add a test using the colored vitest FAIL line from run 89 round-2 log.
3. Run core tests, merge to main, rebuild, factory restart, Retry run 89.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fix merged to main as c7bf790 (commit 48b97d1). failuresMissingFrom strips control sequences with node:util stripVTControlCharacters before the substring search.
New test "finds a name that vitest colored part by part" uses the real FAIL line from ~/.factory/runs/89/evidence/round-2/pnpm-r-test.log; it fails without the fix and passes with it.
Full run on the fix branch: web 402 passed; core 1110 passed, 3 skipped; daemon 297 passed. Typecheck and build clean. main rebuilt.
Not yet done: factory restart onto the new build and Retry of run 89 (needs the operator).
DoD: systemArchitecture.md and repoStructure.md need no update (no module or behaviour beyond the check itself changed); factory-design.md needs no change.
<!-- SECTION:NOTES:END -->
