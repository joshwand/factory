---
id: TASK-120
title: GitHub pre-release workflow should check docs are current
status: To Do
assignee: []
created_date: '2026-12-11T14:26:13Z'
labels: []
dependencies:
  - TASK-98.8
references:
  - TASK-98
ordinal: 112000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-on to TASK-98 (user, 2026-12-11): before a pre-release, docs should be checked against the code using the update-docs skill, so stale docs do not go out with a release. Not urgent; the repo has no release process yet.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A GitHub Actions workflow runs when a pre-release is created and checks docs/ and README.md against the code using the update-docs skill
- [ ] #2 The workflow reports each stale page and blocks or flags the pre-release
- [ ] #3 The workflow is demonstrated on a pre-release with a deliberately stale page
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
