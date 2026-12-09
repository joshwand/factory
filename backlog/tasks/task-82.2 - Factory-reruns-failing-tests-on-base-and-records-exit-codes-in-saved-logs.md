---
id: TASK-82.2
title: Factory reruns failing tests on base and records exit codes in saved logs
status: To Do
assignee: []
created_date: '2026-12-09T05:14:05Z'
labels:
  - evidence
  - engine
dependencies: []
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 78000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verifiers call rerun failures unrelated without checking (run 37 had 6, never checked on base), and an empty typecheck log cannot be told from a run that never happened (run 30). _memory/knowledgeBase/designs/evidence-presentation.md, Proof rules, asks factory to settle both.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When the verify test rerun fails, factory runs the failing tests on the run's base commit and records each failure as already failing on base or new
- [ ] #2 Check logs the agent saves through factory carry the command and its exit code
- [ ] #3 Tests in packages/core cover a failure that also fails on base, a new failure, and an empty log
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
