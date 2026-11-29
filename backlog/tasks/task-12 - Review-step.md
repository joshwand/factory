---
id: TASK-12
title: Review step
status: To Do
assignee: []
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-11-29T02:32:01Z'
labels:
  - m2
  - review
dependencies:
  - TASK-11
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every change gets an adversarial review by a different model before a human sees it (design section 6, existing workflow step 3).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Reviewer session gets the task, the diff against base and verify results, and must return findings matching a zod schema (severity blocking/minor/nit, file, line, summary, scenario)
- [ ] #2 Reviewer model differs from the implementer model; config that sets them equal is rejected
- [ ] #3 The reviewer cannot modify the worktree (enforced by tool restrictions, checked by test)
- [ ] #4 Findings are stored as review findings on the run and summarised in task notes
- [ ] #5 Reviewer sessions are restricted with the SDK tools option to read-only tools, with the diff passed in the prompt; an opt-in live test shows a write attempt fails
- [ ] #6 The reviewer also receives the verification plan, checks the project's CLAUDE.md/AGENTS.md and the task's DoD against the diff, calls out changes the task did not ask for, and notes what the plan missed
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
