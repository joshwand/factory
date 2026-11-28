---
id: TASK-27
title: 'Engine: restart resume and first live run'
status: To Do
assignee: []
created_date: '2026-11-28T06:41:24Z'
labels:
  - m1
  - engine
dependencies:
  - TASK-26
  - TASK-9
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/vsagent-integration.md
ordinal: 27000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Third engine slice: prove the m1 pipeline on a real repo and that a restart mid-step recovers without two drivers (design sections 6 and 7).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Killing factoryd mid-implement and restarting stops any orphaned claude child, then resumes the step's session with a note to check git status for partial edits
- [ ] #2 Demonstrated on a scratch repo: assigning a task to @factory in Up Next produces a commit on the run branch and the task in Pending Review (run record in notes)
- [ ] #3 The session shows in vsagent under the scratch repo (user confirms)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
