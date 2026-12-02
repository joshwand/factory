---
id: TASK-55
title: factory restart and start --detach
status: To Do
assignee: []
created_date: '2026-12-02T05:40:07Z'
labels:
  - daemon
dependencies: []
priority: high
ordinal: 48000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Restarting factoryd to pick up a new build needs PID lookups and nohup today (factory start runs in the foreground). Add one command that does it, usable by agents without raw kill (user, 2026-12-01).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 factory start --detach starts factoryd in the background, logging to FACTORY_HOME/logs/, and returns once the new instance answers on its port, printing its pid, version and port
- [ ] #2 factory restart stops the running factoryd through factoryd.json and starts a new one detached from the current build, then prints the old and new version
- [ ] #3 By default factory restart waits until no step is running before stopping; --now skips the wait; the wait is reported while it lasts and has a timeout that fails with a clear message
- [ ] #4 factory restart with no running factoryd starts one; a stale factoryd.json is reported and replaced
- [ ] #5 Tests cover detach, restart while idle, restart waiting for a running step, --now, and the stale and not-running cases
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
