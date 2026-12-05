---
id: TASK-23
title: Run queue and concurrency limits
status: Up Next
assignee:
  - '@factory'
created_date: '2026-11-28T06:37:54Z'
updated_date: '2026-12-05T21:05:33Z'
labels:
  - m4
  - engine
dependencies:
  - TASK-10
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
factoryd runs one run at a time across every project: RunEngine has a single processing loop with one AbortController, and nextRun() picks from all projects, so a long run in one project holds up every other project (seen 2026-12-05: factory TASK-71.1 queued behind vsagent TASK-159.4). The global concurrencyLimit config field exists but nothing reads it. The user decided (2026-12-05) that limits are configurable globally and per project, defaulting to 3 runs in flight overall and 1 per project. Git and backlog writes are already serialised per main checkout by mainCheckoutMutex.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The global config.yml concurrencyLimit (default 3) caps runs in flight across all projects, and a per-project concurrencyLimit in factory.yml (default 1) caps each project; a run is in flight while its state is one of RESUMABLE_RUN_STATES, and queued, awaiting-human, awaiting-plan (once it exists) and blocked runs do not count
- [ ] #2 A queued run in one project starts while another project has a run in flight, up to the global limit; tested with two projects and a fake runner
- [ ] #3 Within a project a merging run comes first, then a mid-flight run to resume, then queued runs in task priority then ordinal order
- [ ] #4 Each run in flight has its own abort signal: engine stop() interrupts all of them and leaves each resumable, a restart resumes them all, and factory restart waits for every one
- [ ] #5 Queue position is visible in the web app
- [ ] #6 Demonstrated on a scratch factoryd with two projects (verify-factory skill): runs in both projects are in flight at the same time, and a second task in the same project stays queued
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
