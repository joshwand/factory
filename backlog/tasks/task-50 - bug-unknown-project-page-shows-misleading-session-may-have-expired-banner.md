---
id: TASK-50
title: 'bug: unknown project page shows misleading ''session may have expired'' banner'
status: To Do
assignee: []
created_date: '2026-12-01T23:22:11Z'
labels: []
dependencies: []
references:
  - packages/web/src/lib/useFactoryData.ts
  - _memory/knowledgeBase/evidence/TASK-45/live-demo.md
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Opening /p/<slug> in the web app for a project that does not exist, or one removed from config.yml (hidden since TASK-45), shows 'No project named <slug>' and also the red banner 'Live updates stopped (the session may have expired after a factoryd restart). Run `factory open` to sign in again'. The session is fine. The banner appears because /api/events?project=<slug> returns 404 for an unknown slug, the browser closes the EventSource for good, and useFactoryData (packages/web/src/lib/useFactoryData.ts) treats any closed stream as an expired session. Reproduced on main before TASK-45 with a made-up slug; screenshot in _memory/knowledgeBase/evidence/TASK-45/before-unknown-project-url.png.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Opening /p/<slug> for an unknown or unconfigured project shows 'No project named <slug>' without the session-expired banner
- [ ] #2 A real expired session (factoryd restarted with a new token) still shows the sign-in-again banner
- [ ] #3 Tests cover both cases
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
