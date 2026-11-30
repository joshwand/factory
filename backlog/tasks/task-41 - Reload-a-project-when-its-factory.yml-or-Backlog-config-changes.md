---
id: TASK-41
title: Reload a project when its factory.yml or Backlog config changes
status: To Do
assignee: []
created_date: '2026-11-30T07:36:29Z'
updated_date: '2026-11-30T07:52:15Z'
labels:
  - daemon
dependencies: []
priority: low
ordinal: 41000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
factoryd reads each project's factory.yml and Backlog config only at startup and when the global config.yml changes, so edits to either (for example turning Backlog auto_commit on or off, or fixing an invalid factory.yml) do not show on the board or take effect until a restart. Known gap recorded in TASK-18 (user, 2026-11-30: fix later).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Editing a project's factory.yml reloads that project (enable, disable, new config) without a factoryd restart
- [ ] #2 Editing a project's Backlog config sets or clears the auto-commit warning without a restart, and the board shows it live
- [ ] #3 A half-written or invalid file disables the project with its error and recovers when the file is fixed
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
From the TASK-18 round 2 review (2026-11-30), also in scope here:
- A config reload that changes only a project's statuses or statusMap.done emits no project change, so an open board keeps the old columns until a reload.
- Overlapping syncProjects calls from quick config.yml changes can finish out of order and leave the older status set (the watchers share this race); run syncs one after another.
<!-- SECTION:NOTES:END -->
