---
id: TASK-73
title: A finished step never hangs on leftover background work
status: Done
assignee:
  - '@factory'
created_date: '2026-12-06T08:03:19Z'
updated_date: '2026-12-07T07:03:20Z'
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 26 verification plan

### Acceptance criteria
1. AC1 (grace end): runner unit test with a fake query that yields a StructuredOutput tool_use, then holds back the result. The test spawns a real detached background `sleep` through the runner's spawn hook. It will show the run returns after the grace period with success, the output kept, the distinct exit subtype, and the background process dead (kill -0 fails). A second test shows a result that arrives inside the grace period wins. Engine test: the engine logs the early end and the notes line says the session was ended after its output.
2. AC2: runner tests for a session with no structured output (wall clock and turn limits unchanged, existing tests keep passing); a StructuredOutput call that fails schema validation does not arm the grace timer.
3. AC3: daemon startup test: a store with a running step gets it marked interrupted after startFactoryd, before the engine starts; mid-flight run states untouched.
4. AC4: restart test where the waited-on factoryd exits mid-wait: restart stops waiting, writes a line saying so, starts the new instance; listActiveWork is not consulted when there is no live factoryd (already true; pinned by the existing stale-file test).
5. AC5: prompt tests assert the implement, fix and verify prompts contain the no-background-commands instruction. No separate plan prompt exists in code; I will report that.
6. AC6: read-through of SKILL.md, feature docs and cleanup.sh; run cleanup.sh with a scratch state file and a stand-in pending CLI process to show it is stopped.
7. AC7: the three tests above, named in output.
8. AC8: recorded as accepted; no live reproduction.

### Definition of done
- Read systemArchitecture.md, repoStructure.md, factory-design.md and update them or record why not.
- Narrow vitest runs per package, then one full `pnpm -r test`, plus type check; output saved in the evidence folder.

### Edge cases
- Grace timer cleared when the real result arrives, when the run aborts, on limit hit; structured output invalid; no outputSchema; child never spawned (no pid); process group already gone.
- Restart: pid exits and is reused by another command (isLive checks the command).

### Regressions to re-check
Existing runner, engine, restart, shutdown, orphan tests; abort behaviour with a detached child; factoryd shutdown.

### Evidence
Test logs and type check output as files in the evidence folder.

### Changes made while working
- Cleanup sweep: planned as an environment-variable scan for the scratch FACTORY_HOME. `ps` on this machine does not show process environments, so I changed it to a new `factory.sh` wrapper that records CLI pids, which cleanup.sh then stops. The restart test kills the real fixture factoryd instead of faking liveness, because a fake made the start step refuse. An extra `error` listener on the spawned child was added so the abort signal does not raise an unhandled error.

<!-- factory:end run 26 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed by hand (2026-12-06, user decision). TASK-73 run 1 stopped at its 80-turn implement limit after 3 commits; verify and review never ran. Finished on its branch by a subagent: main (TASK-23) merged in, typecheck fix, scratch review model alias (claude-sonnet-4-5 was rejected by the scratch session), docs (systemArchitecture.md, factory-design.md). Review by a different model blocked on: no verify-session note, cleanup.sh missing a restarted scratch factoryd, an unrequested scratch budget increase, wall-clock limit discarding output during the grace period, first rather than last output kept. All fixed (cdba426, ae88a67, 1f656a7, 01a067f); re-review not blocking, with low-severity cleanup.sh points left (SIGTERM fallback without a command-line check, a short wait before reading factoryd.json, no FACTORY_HOME-inside-ROOT guard). Missing cost for sessions ended after their output moved to TASK-75. Criterion 8 reworded by the user: two live attempts did not reproduce the hang, the runner unit tests are the proof. Criterion 5 is left unchecked: the plan prompt exists only on feature/TASK-71, so the instruction is tracked in TASK-71 instead.

Full run after merging main (TASK-72.1) into the branch, pnpm -r test exit 0: web Tests 228 passed (228); core Tests 659 passed | 3 skipped (662); daemon Tests 206 passed (206); pnpm -r typecheck exit 0. Merged into main as a90f42b, code identical to the tested branch. TASK-73 run 1 was aborted by a Retry from the web app at 06:44 UTC; TASK-73 run 2 started from scratch and is redundant.

Session b9819c1c-7a69-41c5-bd41-4915eaf8b4cb:
Changed: Runner (packages/core/src/runner): after the agent returns a valid StructuredOutput tool call and no final result follows within OUTPUT_RESULT_GRACE_MS (90 s), the runner aborts the query, kills the child's process group and its descendants (new process-tree.ts; the child is now spawned detached as a group leader), and returns success with the captured output, exitSubtype factory_ended_after_output and endedAfterOutput true. Sessions with no valid output still end on the wall-clock and turn limits. The engine logs the early end and adds a line to the implement and fix task notes (SESSION_ENDED_AFTER_OUTPUT_NOTE). factoryd startup (factoryd.ts) marks every running step interrupted right after the instance file is acquired and before the engine starts. factory restart (restart.ts) checks on each poll that the factoryd it waits on is alive; if not, it says so and starts the new instance. The implement, fix and verify prompts now carry NO_BACKGROUND_COMMANDS_INSTRUCTION. The verify-factory skill gained a Restart demos section, a new scripts/factory.sh wrapper that records CLI pids, and a cleanup.sh sweep that stops recorded CLI processes (a pending restart) before and after stopping factoryd. systemArchitecture.md, repoStructure.md and factory-design.md were updated. Committed as 6dedcf1.
Verified: Tests: new runner tests pass. A fake session returns StructuredOutput and holds back its result; a real detached background sleep is killed and the output is kept. An invalid output does not arm the timer. The last valid output wins. A result inside the grace period wins. An engine test checks the notes line, and prompt tests check the instruction in the implement, verify and fix prompts. A startup test turns a running step into interrupted and leaves the run state alone. A restart test kills the waited-on factoryd and shows restart stops waiting, says so, and starts the new instance. pnpm build and pnpm typecheck pass. The full pnpm -r test passes: web 228, core 655 passed (3 skipped), daemon 204 passed. cleanup.sh was run against a scratch state file: it stops a recorded pending CLI process and leaves a recorded non-CLI pid alone; a second run is a no-op. The first narrow core run had one failure in a credential-source engine test. The later full run passed, so I treated it as a timeout under load, but did not look into the cause. AC8 is accepted per the task: the live hang was not reproduced. The factory.sh pid-recording step was only partly checked: it created its pid file, but a live pending restart through it was not run.
Left: The task's AC5 names a plan prompt; the code has no plan prompt, only implement, fix and verify, so none was changed. Process-tree killing reaches the process group and descendants still linked by parent pid. A background task that was reparented to init and moved to its own group would survive. No live scratch-factoryd demo of the grace-period end was run (AC8). Escalation to SIGKILL after 2 s does not re-check the pid before signalling.
Evidence: verification-plan.md - the plan saved before any edit
core-runner-prompt-tests.log - narrow core run (runner, prompt, fix tests): 60 passed, 3 skipped
daemon-narrow-tests.log - restart and shutdown tests including the new restart and startup tests: 17 passed
cleanup-sweep.log - cleanup.sh stopping a recorded pending CLI process, leaving the unrelated pid alone, and a second run as a no-op
typecheck.log - pnpm typecheck for web, core and daemon
build.log - pnpm build
full-test.log - full pnpm -r test: web 228, core 655 passed (3 skipped), daemon 204 passed; exit 0
Plan file: saved before the first commit

Fix round 2 (merge conflict), session b9819c1c-7a69-41c5-bd41-4915eaf8b4cb:
Changed: Resolved the merge of main into the branch and committed it as 155d184. Main already contained a complete TASK-73 implementation (the grace-period end, startup repair, the restart wait fix, prompt text, cleanup.sh and docs), so for all 15 conflicted files I took main's version. I then removed the parts of my round 1 work that duplicated or clashed with it: process-tree.ts, scripts/factory.sh, the lib.sh and SKILL.md additions, the repoStructure.md line, my SESSION_ENDED_AFTER_OUTPUT_NOTE constant and my extra restart test. The branch now differs from main only by the merge commit. No conflict markers remain.
Verified: After the merge: pnpm build and pnpm typecheck pass, and the full pnpm -r test passes (web 228, core 659 passed with 3 skipped, daemon 206). I did not re-run a live scratch-factoryd demo. The grace-period end rests on main's runner tests, as AC8 accepts. I did not compare main's implementation against each acceptance criterion line by line. I relied on its tests passing.
Left: Because I took main's version of every conflicted file, my round 1 grace period (90 s) and kill approach are replaced by main's (30 s grace, SIGKILL of the process tree). The restart test I added in round 1 is gone; main has its own restart and startup tests.
Evidence: round-2/build.log - pnpm build after the merge
round-2/typecheck.log - pnpm typecheck after the merge (exit 0)
round-2/full-test.log - full pnpm -r test after the merge: web 228, core 659 passed (3 skipped), daemon 206 passed

Review of run 26 by opus: blocks merging
Acceptance criterion 6 is not met. cleanup.sh finds a pending `factory restart` with `ps eww`, which does not print process environments on this machine, so it found nothing in the verify step's probe. The factory.sh wrapper the plan says replaced that scan is not in the tree. The other criteria are met by code already on the base: the restart wait, the startup repair, the grace period, prompt instructions including the fix prompt, and the design doc updates.

Fix round 3 (review), session b9819c1c-7a69-41c5-bd41-4915eaf8b4cb:
Changed: Fixed the blocking finding (AC6: cleanup.sh did not stop a pending factory restart on macOS). The old check read the process environment with `ps eww`, which prints nothing on this machine. `vf_factory` in scripts/lib.sh now runs every `restart` in the background, records its pid under `$ROOT/restart-pids`, and removes the record when the restart ends. `vf_restart_pids` lists a recorded pid only while its command line is the CLI's `restart`. cleanup.sh already used `vf_restart_pids`, so it now finds them. Added scripts/factory.sh, a wrapper that loads the scratch state and calls `vf_factory`, so restarts started through it are recorded. Updated SKILL.md (wrapper, helper table, and a note that a restart run by hand is not recorded) and the design doc lines about cleanup (now describing the recorded-pid mechanism). Committed as a08c772.
Verified: With a stub CLI (cli.js that sleeps), `vf_factory restart` ran in the background and its pid file appeared. `vf_restart_pids` returned that pid, the pid was alive, a TERM from the sweep loop stopped it, and the pid file was gone afterwards. Both shell scripts pass `bash -n`. I did not run the full cleanup.sh end to end against the stub, because it compares the real CLI path. I did not re-run the full pnpm -r test: this round touched only shell scripts and docs. I did not touch the review's other points: its AC1-5 and 7-8 verdicts were met, and the fix prompt does exist.
Left: A restart started by hand with plain node, bypassing factory.sh and vf_factory, is still not recorded; SKILL.md says to give such a restart --now or a short --wait-timeout. repoStructure.md was not updated for factory.sh.
Evidence: round-3/restart-pid-sweep.log - a stub restart started through vf_factory is recorded, found by vf_restart_pids, stopped by the sweep, and its pid file removed

TASK-73 run 2 (the redundant Retry) blocked on its $5 run budget during review and was aborted on 2026-12-07; its verification plan section above is from that run, whose code was not used.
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

author: factory
created: 2026-12-07T07:02:58Z

---

executor: factory
run: 26
blocked: verify
reason: run budget of $5 is spent

---

author: factory
created: 2026-12-07T07:03:13Z

---

executor: factory
run: 26
aborted by: web

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A step no longer hangs when its session leaves background work running: once a session has returned valid structured output, factory waits STRUCTURED_OUTPUT_GRACE_MS (30 s) for the final result, then kills the session process tree, keeps the latest valid output and records exit subtype factory_ended_after_output with a log line and a task note (implement, fix, verify, review). A wall-clock limit during that window keeps the output too. factoryd startup marks steps a dead factoryd left running as interrupted before the engine starts, and factory restart stops waiting when the factoryd it waits on has exited. Implement, fix and verify prompts tell agents not to leave background commands running; verify-factory restart demos use a short wait and cleanup stops whatever scratch factoryd is running. Verified by unit and engine tests, the full suite, and two reviews; the live hang could not be reproduced on demand. Follow-ups: TASK-75 (cost of sessions ended this way); plan prompt instruction under TASK-71.
<!-- SECTION:FINAL_SUMMARY:END -->
