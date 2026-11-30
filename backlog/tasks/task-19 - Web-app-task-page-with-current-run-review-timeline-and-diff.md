---
id: TASK-19
title: 'Web app: task page with current run review, timeline and diff'
status: To Do
assignee: []
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-30T07:11:04Z'
labels:
  - m3
  - web
dependencies:
  - TASK-18
references:
  - _memory/knowledgeBase/designs/factory-design.md
priority: high
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The page where the user judges a run against their intent, one per task (design sections 8.2 and 9). Brought forward as part of the read-only slice so dogfood runs can be reviewed in the app; it renders whatever evidence a run has today (an evidence.md and its artifacts in the run's evidence folder), and TASK-29 adds the per-criterion structure later.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The page is per task (URL carries project and task ID): it shows the current run, lists earlier runs, and links each step to its session
- [ ] #2 It renders the run's evidence/evidence.md as markdown at the top, with links into its artifacts (text artifacts viewable in the app, images inline)
- [ ] #3 The file-by-file diff of the run branch against its base, rendered in the app
- [ ] #4 Task description and acceptance criteria, step timeline (session id, model, duration and cost per step) and decision history follow the diff
- [ ] #5 Verified in a browser against factory run 1 (TASK-38) with screenshots in notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-30 decision (user): render evidence.md with marked, sanitized with DOMPurify (new web dependencies approved).
<!-- SECTION:NOTES:END -->
