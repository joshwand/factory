---
id: TASK-36
title: Human intervention and exception flows
status: To Do
assignee: []
created_date: '2026-11-29T06:10:31Z'
labels:
  - m3
  - engine
dependencies:
  - TASK-31
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The user works outside factory too: reopening finished tasks, resuming factory sessions in vsagent, editing worktrees, discussing plans in the main checkout, moving task status by hand. Each needs a defined outcome so it does not fight a run (design section 6, human intervention and exception flows).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Reopening a done task (back to ready with the trigger assignee) starts a new run whose prompt includes the previous run's final summary and the reopen comment; factory unchecks the criteria it had checked
- [ ] #2 On Approve or Send back, factory reruns verify and review first when the worktree changed since the last verify
- [ ] #3 A task edited while its run is open is flagged on the task page, and the next fix step receives the new version
- [ ] #4 A manual status change on a task with an open run is treated as Abort, with a task comment
- [ ] #5 Each flow is covered by a test with the fake runner
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
