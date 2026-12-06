---
id: TASK-73
title: A finished step never hangs on leftover background work
status: In Progress
assignee:
  - '@factory'
created_date: '2026-12-06T08:03:19Z'
updated_date: '2026-12-06T08:03:20Z'
labels:
  - engine
  - runner
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 70000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Run 23 (TASK-23) blocked on 2026-12-05 although its round 2 verify had passed. During the live demo the verify agent ran factory restart against a scratch factoryd; Claude Code moved the command to the background after its 2 minute Bash timeout, and it kept waiting (default 30 minutes) for two scratch runs left in prepare after the agent stopped the scratch factoryd and deleted its folder. The agent returned its structured output at 22:12:54, but the session sent no final result while the background task ran, so the step ended only at factory wall-clock limit (22:35:23) and factory discarded the result. Two weaknesses made this possible: factory restart keeps waiting after the factoryd it waits on has exited, and step rows left running by a dead factoryd stay running in state.db until the engine next processes that run, so the database claims work is running when nothing is. The user asked for engine and guidance fixes plus a startup repair.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When a session has returned its structured output and no final result arrives within a grace period (a named constant), the runner aborts the query, kills the session child process group including background shell tasks, and returns the step as successful with that output and a distinct exit subtype; the engine logs it and the step notes say the session was ended after its output
- [ ] #2 A step whose session never returned structured output still ends on the existing wall-clock and turn limits as before
- [ ] #3 At factoryd startup, after confirming no other live factoryd owns the home and before the engine starts, every step row in state running is marked interrupted (its recorded child pid handled as today), so state.db never shows a running step without a live factoryd; mid-flight run states are left for the engine to resume as today
- [ ] #4 factory restart stops waiting as soon as the factoryd it is waiting on is no longer alive, says so, and goes on to start the new instance; listActiveWork is not consulted for a home with no live factoryd
- [ ] #5 The implement, fix, verify and plan prompts tell the agent not to leave commands running in the background when it finishes, and to stop any it started
- [ ] #6 The verify-factory skill demos use factory restart --now or an explicit short --wait-timeout, and cleanup.sh stops every process the scratch run started, including a pending factory restart
- [ ] #7 Tests: a fake session that returns structured output and then holds back its result ends after the grace period with the output kept; a startup test turns a running step into interrupted; a restart test stops waiting when the waited-on pid exits
- [ ] #8 Demonstrated on a scratch factoryd: a verify agent that starts a long background command and then finishes ends its step within the grace period, and the run continues to review
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-06T08:03:20Z

---

executor: factory 6ad8eb8-dirty
run: 25
starting: worktree

---
<!-- COMMENTS:END -->
