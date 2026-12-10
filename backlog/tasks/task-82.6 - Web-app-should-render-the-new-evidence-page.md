---
id: TASK-82.6
title: Web app should render the new evidence page
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-10T04:12:21Z'
labels:
  - evidence
  - web
dependencies:
  - TASK-82.5
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 82000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The task page renders evidence.md and lists files. It needs the new page's layout: severity dots, problem blocks shaped for a later reply control, inline frames with captions, and the narrative, costs and file list collapsed (_memory/knowledgeBase/designs/evidence-presentation.md). Covers TASK-29's evidence criteria.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The task page shows the scorecard, problems, check after merge, agent decisions, walkthrough and coverage in that order, with the narrative, costs and files collapsed
- [ ] #2 Walkthrough screenshots show inline with their caption and open full size
- [ ] #3 Walkthrough and coverage stay open on a run with no problems
- [ ] #4 Checked in a headless browser against a scratch factoryd, with screenshots in the task notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
