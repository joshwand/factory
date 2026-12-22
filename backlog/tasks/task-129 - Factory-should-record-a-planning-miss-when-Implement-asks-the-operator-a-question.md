---
id: TASK-129
title: >-
  Factory should record a planning miss when Implement asks the operator a
  question
status: To Do
assignee: []
created_date: '2026-12-20T06:19:04Z'
labels: []
dependencies:
  - TASK-128
priority: low
type: enhancement
ordinal: 138000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-128 makes Plan investigate the code so that operator questions reach Spec Review before implementation starts. Nothing shows how often that fails: when Implement calls `ask_operator` mid-run, the question and answer go by as a task comment and the operator has no count of them. Recording each such question against the run lets the operator see how often Plan misses a question and which kinds it misses, and tune the plan prompt from that. The record should use run Statements from TASK-122 (for example a note linked to the run) and should not add a second kind of record.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When Implement or Fix asks the operator a question after the spec was approved, factory records a Statement on the run that marks it as a question Plan did not raise, with the question text, the step that asked and a link to the operator answer.
- [ ] #2 A question asked during Plan or Spec Review is not recorded as a miss.
- [ ] #3 The operator can see the misses for a run on its Evidence page, and a count of misses across runs from the CLI or the web app.
- [ ] #4 Tests cover a run with a mid-implementation question, a run with none, and a run whose only question came during Plan.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
