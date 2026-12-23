---
id: TASK-148
title: >-
  Resuming a verify step that failed after its report was accepted should not
  block the run for a missing report
status: To Do
assignee: []
created_date: '2026-12-23T06:49:07Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/engine.ts
  - packages/core/src/engine/constants.ts
  - TASK-141
  - TASK-127
type: bug
ordinal: 151000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A verify step can fail after the agent has handed in its report and factory has accepted it, for example when the rerun of failing tests on the base commit cannot start. When the operator resumes the run, factory continues the same agent session and requires a new report, but the resume note gives only the reason for the failure and says to finish the work and give the final summary. The agent can reasonably conclude that its accepted report still counts, so it submits nothing and the run blocks again.

Seen in TASK-141 run 1 on 2026-12-22. The report was accepted (step 1771), then the base-commit rerun failed because the disk was full. After the first resume (step 1793) the agent said factory had accepted its report and it could not submit another, and the run blocked with "the verify session ended without an accepted report: it never called submit_report". A second resume worked (step 1796), probably because that block reason, which the resume note includes, named the missing call. The operator had to notice the second block and resume again.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Resuming a verify step that failed after its report was accepted reaches the base-commit test rerun without a second operator resume
- [ ] #2 If the worktree changed after the report was accepted, the old report is not used without being checked again
- [ ] #3 Resuming a verify step that failed before any report was accepted still requires a report
- [ ] #4 A test covers an accepted report, a failed base-commit rerun and one resume, and fails without the fix
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
