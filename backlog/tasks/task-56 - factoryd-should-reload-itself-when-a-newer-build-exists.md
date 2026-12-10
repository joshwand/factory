---
id: TASK-56
title: factoryd should reload itself when a newer build exists
status: To Do
assignee: []
created_date: '2026-12-02T05:40:07Z'
updated_date: '2026-12-10T04:12:21Z'
labels:
  - daemon
dependencies:
  - TASK-55
priority: low
ordinal: 49000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up to the restart command: factoryd notices when the built code on disk is newer than the code it runs (for example after a merge and pnpm -r build) and restarts itself through the same path as factory restart the next time no step is running (user, 2026-12-01: later).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 factoryd detects a newer build on disk and logs it
- [ ] #2 It restarts itself only when no step is running, using the restart path from the restart task
- [ ] #3 The web app shows when a newer build is waiting for an idle moment
- [ ] #4 Can be turned off in the global config
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #5 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #6 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-02T08:08:58Z

---

Seen 2026-12-02 while checking TASK-54: after the TASK-54 merge, `factory restart` brought factoryd back up on the old code. Nobody had rerun `pnpm -r build`, so packages/*/dist was still from 22:18 local the night before. The version factoryd logs comes from git (`2a8f45c-dirty`), so it looked current. Detecting a newer build only helps once something actually builds after a merge. Either this task or the merge step should run the build, or factoryd should compare the dist build time with HEAD and warn when dist is older.

---
<!-- COMMENTS:END -->
