---
id: TASK-16
title: External verifier for project-owned scripts
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-29T03:01:06Z'
labels:
  - m2
  - verify
dependencies:
  - TASK-14
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 16000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
vsagent's verification needs its own E2B desktop pipeline (pnpm verify-cloud). Factory should run such scripts and read their report rather than reimplement them (design section 8).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Runs a configured command with the checklist and task id substituted, in the worktree
- [ ] #2 Reads the script's report.json (vsagent verify-cloud format) into verifier items and copies cited artifacts into the bundle
- [ ] #3 Tests use a stub script that writes a report.json
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Archived 2026-11-28: the external verifier kind was dropped from the design. Project-owned pipelines such as vsagent's pnpm verify-cloud run as a commands entry or from the project's driver instructions (design section 8.3).
<!-- SECTION:NOTES:END -->
