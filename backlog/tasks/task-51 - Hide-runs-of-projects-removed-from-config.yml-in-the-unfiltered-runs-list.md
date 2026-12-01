---
id: TASK-51
title: Hide runs of projects removed from config.yml in the unfiltered runs list
status: To Do
assignee: []
created_date: '2026-12-01T23:22:11Z'
labels: []
dependencies:
  - TASK-45
references:
  - packages/daemon/src/http/api-routes.ts
  - packages/daemon/src/projects-sync.ts
ordinal: 46000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-45 hid projects that are no longer in config.yml from /api/projects and made the project-scoped routes return 404 for them, but GET /api/runs without a project filter (the Runs page with 'All projects') still returns runs belonging to removed projects. Those runs link to project pages that now 404. Filter them out using the same isProjectConfigured option that api-routes.ts already uses. The rows stay in the store, so re-adding the path to config brings the runs back.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 GET /api/runs without a project filter excludes runs whose project is not in config.yml
- [ ] #2 Runs of a removed project reappear when its path is added back to config.yml
- [ ] #3 A server test covers the unfiltered runs list with a removed project
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
