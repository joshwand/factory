---
id: TASK-55
title: factory restart and start --detach
status: Done
assignee:
  - '@claude'
created_date: '2026-12-02T05:40:07Z'
updated_date: '2026-12-02T08:08:58Z'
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
- [x] #1 factory start --detach starts factoryd in the background, logging to FACTORY_HOME/logs/, and returns once the new instance answers on its port, printing its pid, version and port
- [x] #2 factory restart stops the running factoryd through factoryd.json and starts a new one detached from the current build, then prints the old and new version
- [x] #3 By default factory restart waits until no step is running before stopping; --now skips the wait; the wait is reported while it lasts and has a timeout that fails with a clear message
- [x] #4 factory restart with no running factoryd starts one; a stale factoryd.json is reported and replaced
- [x] #5 Tests cover detach, restart while idle, restart waiting for a running step, --now, and the stale and not-running cases
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [x] #4 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #5 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #6 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Approach (packages/daemon):
- factory start --detach: spawn process.execPath with the same CLI script and `start` (detached, own session, stdin ignored, stdout and stderr appended to FACTORY_HOME/logs/factoryd.out, the child not double-logging to stdout), unref, then poll factoryd.json until it names the child pid with a port and GET /api/projects with the bearer answers 200. Prints pid, version, port. Fails with the log tail if the child exits first or a timeout passes.
- factory restart [--now] [--wait-timeout <duration>]: read factoryd.json. Not running: start detached. Stale: report and start detached (start replaces the file). Live: unless --now, poll the store (read-only) until no step is in state running, printing what it waits for once and then periodically, failing after the timeout (default 30m) with a message naming the running step(s) and saying --now skips the wait; then stopInstance and start --detach; print old and new version.
- The restart spawns the CLI script on disk, so it runs the current build.

Verification plan:
- AC1: test that spawns a real detached factoryd (test home, port 0 via config, fake runner if possible, else the real CLI against dist) and checks the printed pid, version, port and that the parent returned while the child lives; live terminal transcript under a scratch home.
- AC2: test restart while idle: old pid gone, new pid answers, output names both versions; live transcript.
- AC3: test with a step row in state running: restart reports waiting, finishes after the step is marked done; a second test times out with the message; --now test proceeds at once.
- AC4: tests for not-running and stale factoryd.json.
- AC5: the tests by name; full pnpm -r test summary line.
Edge cases: child crashes on start (port taken), factoryd.json written but HTTP not answering, step starts between the idle check and SIGTERM (it is interrupted and resumed on the next start, as today), stop timeout.
Nearby features to re-check: factory start in the foreground, factory stop, the refusal of a second start, orphan cleanup.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## How to review

Built together with TASK-52 on branch `task-52-55` (c1102bc, c1f2be8, f5afaf1, c0f258b on top of main 4190659). Nothing is merged.

- Diff: `git diff main...task-52-55`
- Try it on the branch build: `factory start --detach`, `factory restart`, `factory restart --now`, `factory help`.

## What changed for you

- `factory start --detach` starts factoryd in the background, waits until it answers on its port, then prints `factoryd started in the background: pid N, version V, port P` and where the logs are (`FACTORY_HOME/logs/factoryd.log`, with stdout and stderr in `factoryd.out`). If the new factoryd exits early or does not answer within 60 s, the command fails and shows the last lines of both logs.
- `factory restart` waits until no step is running and no run is between steps. It prints what it is waiting for, stops factoryd through `factoryd.json`, starts the build on disk detached, and prints `restarted factoryd: <old version> (pid A) -> <new version> (pid B), port P`. `--now` skips the wait. `--wait-timeout <duration>` (default 30m) gives up with a message naming what is still running and mentioning `--now`.
- With no factoryd running, `restart` says so and starts one. With a stale `factoryd.json`, it reports the dead pid and starts a new one.
- Bad arguments (`factory start foo`, unknown flags, a bad duration) print one line instead of a stack trace.

Live run under a scratch home (excerpt from [cli-transcript.txt](../../_memory/knowledgeBase/evidence/TASK-55/cli-transcript.txt)):

```
$ factory restart --wait-timeout 3s
waiting for running steps to finish before restarting (--now skips the wait): run 1 (TASK-99, implement)
gave up after 3s waiting for running steps: run 1 (TASK-99, implement); factoryd was not restarted. Use --now to restart anyway ...
$ factory restart
waiting for running steps ...: run 1 (TASK-99, implement)
no steps running after 4s; restarting
restarted factoryd: c1f2be8 (pid 24510) -> c1f2be8 (pid 24655), port 4799
```

The wording later changed from "running steps" to "running work" when runs between steps started counting; see [cli-transcript-review-fixes.txt](../../_memory/knowledgeBase/evidence/TASK-55/cli-transcript-review-fixes.txt).

## Significant changes

- New `packages/daemon/src/detach.ts` and `restart.ts`.
- New core module `packages/core/src/store/readonly.ts`: `openDatabaseReadOnly` opens `state.db` read-only. It never creates the file or migrates, and refuses a schema version it does not know. `listActiveWork` returns running steps plus runs in `RESUMABLE_RUN_STATES` with no running step. `restart` uses this so a newer CLI build cannot migrate the running daemon's database.
- The detached child gets `FACTORY_DETACHED=1` so it does not echo its log to stdout. The CLI deletes the variable before starting factoryd, so agent steps do not inherit it. If `ASDF_NODEJS_VERSION` is unset, the child gets it set to the running Node version.
- The child runs the `cli.js` next to the running module, so its command line matches the existing factoryd check.
- `parseDuration` throws a typed `DurationError`; new `formatDuration` in `prune.ts`.
- Test fixture `packages/daemon/src/test-fixtures/factoryd.js`: a stand-in factoryd that the tests spawn as a real detached process.
- Docs: systemArchitecture.md (factoryd and CLI) and repoStructure.md.

## Evidence per criterion

| # | Criterion | Result | How it was shown | Artifact |
|---|---|---|---|---|
| AC1 | start --detach: background, logs in FACTORY_HOME/logs, returns once it answers, prints pid/version/port | shown | Tests and live run | `detach.test.ts` (start, early exit, a child that never answers fails at its deadline); cli-transcript.txt |
| AC2 | restart stops through factoryd.json, starts detached from the current build, prints old and new version | shown | Tests and live run | `restart.test.ts` idle restart; cli-transcript.txt |
| AC3 | Waits for running work by default; --now; waiting reported; timeout fails clearly | shown | Tests and live run | `restart.test.ts` (running step, run between steps, timeout message, --now); both transcripts |
| AC4 | Not running starts one; stale file reported and replaced | shown | Tests and live run | `restart.test.ts`; cli-transcript.txt (not-running and pid 999999 cases) |
| AC5 | Tests cover the listed cases | shown | As above | daemon 148 passed |
| DoD1/DoD4 | systemArchitecture.md and repoStructure.md reviewed | shown | Updated on the branch | factoryd and CLI section, new files listed |
| DoD2/DoD5 | Design doc reconciled | shown | Section 9 Auth updated for TASK-52. The design doc has no section on CLI lifecycle, so restart needed no change there. | branch diff |
| DoD3/DoD6 | Narrow tests and full pnpm -r test pass | shown | Full run on c0f258b, run by me after the subagent's run | `web 168 passed; core 431 passed, 2 skipped; daemon 148 passed` |

The Definition of Done list has each item twice (1 to 3 repeated as 4 to 6), apparently from when the task was filed.

## Deviations, judgment calls and open questions

1. A gap remains: a queued run can start in the moment between the last idle check and the stop signal. It is interrupted and resumes on the next start, as it does today. This is documented in systemArchitecture.md.
2. Restart counts runs that are between steps as busy, not only running steps. Without that, restart could stop a run in the middle of a hand-off between steps.
3. Already true before this change: factoryd is recognised only when started as `dist/cli.js start` or `factory start`. A factoryd run from source (`tsx src/cli.ts start`) looks like no instance, so `restart` would start a second one. Not changed here.
4. The detach and restart tests use a stand-in factoryd, because the TypeScript source cannot run directly under Node and `tsx` is not installed. Only the live runs used the real factoryd.
5. Not run live: `--now` interrupting a real agent step that the engine then resumes. The live runs used step and run rows inserted by hand.

## Independent review

Sonnet reviewed the branch (the implementer was Opus). Findings and what was done:
- `restart` opened `state.db` with migrations while the old daemon ran. Fixed with the read-only open (`readonly.test.ts`, plus restart tests for a missing and a newer database).
- A run between steps counted as idle. Fixed (judgment call 2).
- The readiness request had no timeout, so `start --detach` could hang. Fixed with a per-request timeout and a test using a child that never answers.
- Bad arguments printed stack traces. Fixed; see the live transcript.
- `FACTORY_DETACHED` leaked into child processes. Fixed and tested.
- "gave up after 0s" for short timeouts. Now prints milliseconds.
- The usage text hard-coded 30m. It now comes from the constant.
- The race between the idle check and the stop: documented (judgment call 1).
- Factoryd run from source is not recognised: noted, not changed (judgment call 3).

## Diff summary

- `packages/daemon/src/detach.ts`, `restart.ts` and their tests: the new commands.
- `packages/daemon/src/cli.ts`: subcommands, argument parsing, usage text.
- `packages/daemon/src/prune.ts`: typed duration error and `formatDuration`.
- `packages/daemon/src/test-fixtures/factoryd.js`, `test-helpers.ts`: the stand-in factoryd and its helpers.
- `packages/core/src/store/readonly.ts` and its test, plus the `store/index.ts` export: read-only database access for the idle check.
- `_memory` docs.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-02T08:08:58Z

---

Seen 2026-12-02: `factory restart` restarts on whatever is in dist and does not build first. After a merge it brings back the old code, while the logged version (from git) says it is current. Follow-up is noted on TASK-56 (self-reload); either restart should build first or warn when dist is older than HEAD.

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added factory start --detach (background start, logs in FACTORY_HOME/logs, returns once the new instance answers) and factory restart [--now] [--wait-timeout] (waits for running steps and runs between steps via a read-only state.db check, stops through factoryd.json, starts the build on disk detached, prints old and new versions; handles not-running and stale factoryd.json). Known gap: a queued run starting between the last check and SIGTERM is interrupted and resumes next start. Merged to main in a5496f6; full pnpm -r test on main: web 168, core 431 (2 skipped), daemon 148 passed.
<!-- SECTION:FINAL_SUMMARY:END -->
