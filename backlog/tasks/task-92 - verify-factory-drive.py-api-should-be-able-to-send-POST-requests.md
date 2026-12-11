---
id: TASK-92
title: verify-factory drive.py api should be able to send POST requests
status: To Do
assignee: []
created_date: '2026-12-10T02:46:38Z'
updated_date: '2026-12-10T02:53:24Z'
labels:
  - verify-factory
dependencies: []
references:
  - .claude/skills/verify-factory/scripts/drive.py
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Bug: the skill documents `drive.py api PATH --method POST --json ...` for authenticated writes, but drive.py sends no Origin header and the daemon rejects the request with 403 missing-origin. Seen while live-checking TASK-82.4: `drive.py api /api/runs/1/retry --method POST` failed, and the agent had to click Retry in the browser instead. Until this is fixed, a verification cannot use the HTTP API for any write.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 drive.py api write requests should send the Origin header that the scratch daemon accepts
- [ ] #2 A POST through drive.py api, such as a retry of a blocked scratch run, should succeed, and the change should show in GET /api/runs
- [ ] #3 SKILL.md should include a working POST example
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
