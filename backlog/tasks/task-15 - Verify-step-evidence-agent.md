---
id: TASK-15
title: 'Verify step: evidence agent'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-02T03:36:07Z'
labels:
  - m2
  - verify
dependencies:
  - TASK-14
  - TASK-28
  - TASK-34
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The verify step is an agent session that reads the task's requirements and the repo, works out what evidence to produce and how, produces it, and packages it in the evidence format factory presents (TASK-14). It has three jobs: prove the task's requirements were met, prove nothing else broke and the repo's working agreements were followed, and hand that proof to the operator as evidence. Factory does not prescribe how the app is exercised or how related features are tracked; that is the repo's own guidance, such as a verification skill (design section 8.3, user 2026-12-01).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The verify step runs an agent session in the worktree that reads the task (description, acceptance criteria, DoD, verification plan), the diff against base and the repo's own guidance; factory starts the configured dev server first and adds the MCP servers listed under verify.app
- [ ] #2 The agent reports a result per acceptance criterion and DoD item, plus its regression and working-agreement checks, each citing an artifact it captured; a result without one counts as fail
- [ ] #3 The agent packages its write-up, artifacts and results in the evidence format defined by TASK-14, and the verify step's cost is recorded on its step
- [ ] #4 The agent may write only to the run's evidence folder; a change to the worktree during the step blocks the run (tested)
- [ ] #5 The agent reruns the project's configured test command as a backstop; a failing rerun blocks the run regardless of other results, and its transcript goes into the evidence
- [ ] #6 When the repo has no verification guidance, the write-up says so and suggests adding a verification skill
- [ ] #7 Project config: verify.tests and verify.app (start, url, mcp, instructions) replace the old verify list schema
- [ ] #8 Demonstrated on a sample project with one passing and one failing check
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Open from TASK-14 (user, 2026-12-01: decide in this task): when verify blocks a run (for example a failing test rerun), should the evidence step still run so the blocked run has evidence.md and results?
<!-- SECTION:NOTES:END -->
