---
id: TASK-14
title: Evidence bundle
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-28T06:41:23Z'
labels:
  - m2
  - evidence
dependencies:
  - TASK-11
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The human reviewer and the task record both need one evidence format, modelled on vsagent's verify-cloud output (design section 8).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Writes report.json and evidence.md under FACTORY_HOME/runs/<run-id>/evidence/ with run id, git ref and sha, verifier items, artifacts and costs
- [ ] #2 Per-project option copies cited artifacts into the branch at a configured path
- [ ] #3 Appends the evidence summary to task notes; links point at the run's page in the factory web app unless the project commits artifacts into the branch, and never contain absolute or home paths (tested)
- [ ] #4 The evidence step owns the transition to the review status once verify and review exist
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
