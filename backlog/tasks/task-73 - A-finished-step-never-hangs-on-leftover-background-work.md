---
id: TASK-73
title: A finished step never hangs on leftover background work
status: Done
assignee:
  - '@factory'
created_date: '2026-12-06T08:03:19Z'
updated_date: '2026-12-07T06:55:53Z'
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
- [x] #1 When a session has returned its structured output and no final result arrives within a grace period (a named constant), the runner aborts the query, kills the session child process group including background shell tasks, and returns the step as successful with that output and a distinct exit subtype; the engine logs it and the step notes say the session was ended after its output
- [x] #2 A step whose session never returned structured output still ends on the existing wall-clock and turn limits as before
- [x] #3 At factoryd startup, after confirming no other live factoryd owns the home and before the engine starts, every step row in state running is marked interrupted (its recorded child pid handled as today), so state.db never shows a running step without a live factoryd; mid-flight run states are left for the engine to resume as today
- [x] #4 factory restart stops waiting as soon as the factoryd it is waiting on is no longer alive, says so, and goes on to start the new instance; listActiveWork is not consulted for a home with no live factoryd
- [ ] #5 The implement, fix, verify and plan prompts tell the agent not to leave commands running in the background when it finishes, and to stop any it started
- [x] #6 The verify-factory skill demos use factory restart --now or an explicit short --wait-timeout, and cleanup.sh stops every process the scratch run started, including a pending factory restart
- [x] #7 Tests: a fake session that returns structured output and then holds back its result ends after the grace period with the output kept; a startup test turns a running step into interrupted; a restart test stops waiting when the waited-on pid exits
- [x] #8 The live hang could not be reproduced on demand on a scratch factoryd (two attempts on 2026-12-06, including a foreground command auto-backgrounded by Claude Code; both sessions sent their own result), so the grace-period end is proven by the runner unit tests, which kill a detached background task and keep the output (user, 2026-12-06)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed by hand (2026-12-06, user decision). TASK-73 run 1 stopped at its 80-turn implement limit after 3 commits; verify and review never ran. Finished on its branch by a subagent: main (TASK-23) merged in, typecheck fix, scratch review model alias (claude-sonnet-4-5 was rejected by the scratch session), docs (systemArchitecture.md, factory-design.md). Review by a different model blocked on: no verify-session note, cleanup.sh missing a restarted scratch factoryd, an unrequested scratch budget increase, wall-clock limit discarding output during the grace period, first rather than last output kept. All fixed (cdba426, ae88a67, 1f656a7, 01a067f); re-review not blocking, with low-severity cleanup.sh points left (SIGTERM fallback without a command-line check, a short wait before reading factoryd.json, no FACTORY_HOME-inside-ROOT guard). Missing cost for sessions ended after their output moved to TASK-75. Criterion 8 reworded by the user: two live attempts did not reproduce the hang, the runner unit tests are the proof. Criterion 5 is left unchecked: the plan prompt exists only on feature/TASK-71, so the instruction is tracked in TASK-71 instead.

Full run after merging main (TASK-72.1) into the branch, pnpm -r test exit 0: web Tests 228 passed (228); core Tests 659 passed | 3 skipped (662); daemon Tests 206 passed (206); pnpm -r typecheck exit 0. Merged into main as a90f42b, code identical to the tested branch. TASK-73 run 1 was aborted by a Retry from the web app at 06:44 UTC; TASK-73 run 2 started from scratch and is redundant.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-06T08:03:20Z

---

executor: factory 6ad8eb8-dirty
run: 25
starting: worktree

---

author: factory
created: 2026-12-06T08:23:35Z

---

executor: factory
run: 25
blocked: implement
reason: turn limit reached (max turns)

---

author: factory
created: 2026-12-07T06:44:40Z

---

executor: factory
run: 25
aborted by: web
retry: run 2 queued

---

author: factory
created: 2026-12-07T06:44:43Z

---

executor: factory 42311fe-dirty
run: 26
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A step no longer hangs when its session leaves background work running: once a session has returned valid structured output, factory waits STRUCTURED_OUTPUT_GRACE_MS (30 s) for the final result, then kills the session process tree, keeps the latest valid output and records exit subtype factory_ended_after_output with a log line and a task note (implement, fix, verify, review). A wall-clock limit during that window keeps the output too. factoryd startup marks steps a dead factoryd left running as interrupted before the engine starts, and factory restart stops waiting when the factoryd it waits on has exited. Implement, fix and verify prompts tell agents not to leave background commands running; verify-factory restart demos use a short wait and cleanup stops whatever scratch factoryd is running. Verified by unit and engine tests, the full suite, and two reviews; the live hang could not be reproduced on demand. Follow-ups: TASK-75 (cost of sessions ended this way); plan prompt instruction under TASK-71.
<!-- SECTION:FINAL_SUMMARY:END -->
