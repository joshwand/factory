---
id: TASK-15
title: Project-specific verification driver
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-29T06:10:30Z'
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
The checks that prove behaviour differ by project (a webapp in a browser, a desktop app in a VM, a CLI in a terminal), so factory should not build its own generic driver. The verify step runs a driver session the project defines, usually through its own verification skill, and works through the run's verification plan (design section 8.3).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The verify step runs a driver session whose instructions, tools and MCP servers come from the project's config, in the worktree, with the project's dev server started first when configured
- [ ] #2 The driver receives the verification plan and reports a result per check, each citing an artifact it captured (screenshot, recording or transcript); a result without one counts as fail
- [ ] #3 Artifacts and driver cost go into the evidence bundle
- [ ] #4 Demonstrated on a sample project with one passing and one failing check
- [ ] #5 The driver reruns the project's configured test command as a backstop; a failing rerun blocks the run regardless of other results, and its transcript goes into the evidence
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
