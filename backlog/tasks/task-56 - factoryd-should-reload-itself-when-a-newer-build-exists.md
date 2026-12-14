---
id: TASK-56
title: factoryd should reload itself when a newer build exists
status: Pending Review
assignee:
  - '@factory'
created_date: '2026-12-02T05:40:07Z'
updated_date: '2026-12-14T00:27:04Z'
labels:
  - daemon
  - factory:awaiting-human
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 80 verification plan

### Implementation plan

Approach: factoryd watches the newest modification time under the dist folders it runs from. When that time passes the one recorded at start and stays unchanged for a short settle period, it marks a newer build as pending and logs it. When no step is running, it spawns the existing `factory restart` CLI path as a detached child. The web app gets the pending state through a new API route and an SSE message.

1. Config (packages/core/src/config/schema.ts): add `restartOnNewBuild: z.boolean().default(true)` to `globalConfigSchema`, with a constant for the default. Add a schema test. factoryd reads it live through a getter, the way it reads `concurrencyLimit`, so editing config.yml takes effect without a restart. Note the key in the design doc and the architecture doc.

2. New `packages/daemon/src/build-watcher.ts`.
   - Constants: poll interval (30 s), settle time (10 s, so a half-finished `pnpm -r build` does not trigger a restart), and the dist roots. The roots are `packages/daemon/dist`, `packages/core/dist` and `packages/web/dist`, resolved from `import.meta.url` the way `defaultCliPath` and the web dist default are resolved. No magic numbers at call sites.
   - `newestMtime(roots)` scans the dist folders recursively and returns the newest mtime. It ignores `.tsbuildinfo` and returns undefined when a root is missing.
   - `BuildWatcher` records the baseline at start. On each poll it computes the newest mtime. If that is newer than the baseline, it records `detectedAt` and logs `newer build on disk` once. It becomes `ready` after the mtime has been stable for the settle time.
   - When ready and `restartOnNewBuild()` is true, it calls an `isIdle()` check. If idle, it calls `requestRestart()` once; a flag prevents a second spawn while one is in flight, and the flag clears if the child exits non-zero (logged as a warning).
   - `getStatus()` returns `{ pending: boolean, detectedAt, autoRestart, restarting }`. `onChange(cb)` notifies listeners.
   - All of `now`, `stat`, `isIdle` and `requestRestart` are injectable for tests.

3. Idle check and restart spawn. Reuse `openDatabaseReadOnly` and `listActiveWork` from core, as `restart.ts` does, so "idle" means the same thing in both places. Better still, export a small `isIdle(home)` from `restart.ts` and use it in both places. `requestRestart` spawns a detached child, stdio to `logs/factoryd.out`: `process.execPath cli.js restart --wait-timeout 30s`, with `detachedEnv`. That is the same `runRestart` path as `factory restart`. It stops this factoryd with SIGTERM and starts the new build, and the CLI repeats the idle check. Reuse the detach helpers (export a `spawnDetachedCli` helper from `detach.ts` if needed). The log line says `restarting onto newer build`.

4. Wire into `factoryd.ts`. Create the BuildWatcher after the HTTP server starts and register its stop in the ShutdownRegistry. Add a `StartOptions` override for poll and settle times, and for `requestRestart`/`isIdle`, for tests. Pass `buildStatus` to `startHttpServer`.

5. HTTP (packages/daemon/src/http): add `GET /api/factoryd` returning `{ version, build: { pending, detectedAt, autoRestart, restarting } }`. Add an SSE message type `factoryd` pushed on change, looking at events.ts and server.ts for how the hub publishes. Tests go in server.test.ts or a new routes test.

6. Web (packages/web).
   - Add `fetchFactorydStatus` to api.ts and the types to types.ts.
   - Add `build` to `DataState` (state.ts) and an action plus an SSE handler in `useFactoryData.ts`. Load the status on stream open.
   - Render a notice in `App.tsx` below the topbar, as a role=status element with class `build-notice`.
     - Auto-restart on: "A newer build is on disk. factoryd will restart when no step is running."
     - Auto-restart off: "A newer build is on disk. Auto-restart is off; run `factory restart`."
   - The notice disappears after the restart, because a fresh daemon reports no pending build and the stream reconnect reloads state. Add CSS next to the existing alert styles. Add component and hook tests, and a fixtures entry.

7. Tests (daemon): BuildWatcher unit tests with fake clock and fs.
   - No change means no pending state.
   - A newer mtime logs once and marks pending.
   - A mtime still changing within the settle time does not restart.
   - Stable and idle means one restart request.
   - Stable and not idle means no request until idle.
   - `restartOnNewBuild` false means pending but no request.
   - A failed child clears the in-flight flag.
   - Multiple polls make one request.
   - A missing dist folder is tolerated.

8. Docs.
   - Update `_memory/basicTruths/systemArchitecture.md` (factoryd/CLI section, HTTP route list, web notice, config key) and `repoStructure.md` (the new `build-watcher.ts`).
   - Update `_memory/knowledgeBase/designs/factory-design.md`: global config key, auto-reload decision, and the mtime-plus-settle detection choice.
   - If no design change turns out to be needed, say so in the task notes.
   - Run narrow tests (`pnpm --filter @factory/core test`, `--filter @factory/daemon test build-watcher`, `--filter @factory/web test`), then `pnpm -r test` once at the end and paste the summary line.

Open choices I made without asking:
- Default is on.
- Detection is by dist mtime, not git sha. A merge without a build changes HEAD but not the code, so the sha would give false positives.
- The restart is a spawn of the CLI, not an in-process restart.

### Verification plan

All live checks use the verify-factory skill (`.claude/skills/verify-factory`): `launch.sh`, `doctor.sh`, `drive.py snap` and `drive.py api`, and `cleanup.sh` afterwards. They run against a scratch home and port, never the user's factoryd on 4747. The live checks wait for the watcher's poll and settle time (about 45 s) and cost nothing, except the one agent run in scenario 2. That run is the `plain` seed task, about $0.22, which is within the $2 allowance.

### Scenarios

1. Idle factoryd, newer build appears (restarts by itself)
   1. Launch the scratch factoryd with `launch.sh`, then run `doctor.sh`. Record the pid and version in factoryd.json, and capture `/api/factoryd` showing `pending:false`.
   2. Simulate a finished build with `touch packages/daemon/dist/cli.js` in the checkout. A rebuild is not needed, and scratch state is not touched.
   3. Within the poll and settle time, `factoryd.log` shows `newer build on disk`, then `restarting onto newer build`.
   4. factoryd.json now has a new pid. The port is the same. `/api/projects` answers 200 and the browser stays signed in.
   5. `drive.py snap /` after the restart shows no notice, and its console and error banner checks pass.

2. Newer build while a step is running (waits, shows it in the web app, then restarts)
   1. Seed `seed-agent-task.sh plain`, approve the plan, and wait for a step to be `running`.
   2. Touch the dist file.
   3. `drive.py snap /` with `--focus` on the notice shows "A newer build is on disk. factoryd will restart when no step is running." `/api/factoryd` shows `pending:true`. The pid is unchanged while the step runs.
   4. When the run reaches awaiting-human (no step running), factoryd restarts. The new pid appears and the notice is gone. Check the run resumes or stays parked as before with `sqlite3 -readonly` on the runs and steps tables.

3. Auto-restart turned off in config
   1. Set `restartOnNewBuild: false` in the scratch `home/config.yml` (the config watcher picks it up live).
   2. Touch the dist file.
   3. The log shows `newer build on disk` but no restart. The pid stays the same.
   4. `snap` shows the notice with the "Auto-restart is off" wording.
   5. Set the value back to true. The restart happens at the next poll.

4. Build still being written (settle)
   1. Touch the dist file repeatedly for about 15 s (shorter than the settle time between touches).
   2. No restart happens until the touches stop and the settle time passes.

5. Error and empty cases
   - The dist folder is missing or unreadable: the watcher logs nothing noisy and never restarts.
   - The spawned restart child fails (unit test): the in-flight flag clears and a warning is logged.
   - A second pending build while a restart child is in flight does not spawn a second child.
   - Invalid config (non-boolean value): config.yml is reported invalid as for the other keys and the watcher keeps its last good value.

6. Nearby features to re-check
   - `factory restart` and `factory restart --now` by hand against the scratch home still work (restart.test.ts passes, and one manual run).
   - The signin-persistence journey (`drive.py journey signin-persistence`) still passes after a restart.
   - The board, runs, and task-page journeys have no new error banner or console errors.
   - The SSE stream reconnects after the daemon restarts without a "Live updates disconnected" banner staying up.

### Expected methods

Acceptance criteria:

1. AC1 (factoryd detects a newer build and logs it): observed (scenario 1, step 3, log lines), plus test (BuildWatcher unit test).
2. AC2 (restarts only when no step is running, via the restart path): observed (scenario 2, pid unchanged while the step runs, changed after) and test (idle and not-idle unit tests, spawn args equal `restart`), plus read (the spawned command is the `restart` CLI path).
3. AC3 (web app shows the waiting build): observed (scenario 2 screenshot and ARIA snapshot, cropped to the notice, with its `-full.png` companion), plus test (web component and hook tests, and the `/api/factoryd` route test).
4. AC4 (can be turned off in the global config): observed (scenario 3), plus test (schema default and `false`, and the watcher does not request a restart).

Definition of done (numbered as in the task; items 4 to 6 repeat items 1 to 3):

1. DoD 1 (review systemArchitecture.md and repoStructure.md): read (diff shows the updates, or the task notes record why none is needed).
2. DoD 2 (reconcile factory-design.md): read (diff of the design doc, or a note in the task).
3. DoD 3 (narrow tests, then full `pnpm -r test` once at the end, with the summary line pasted in the notes): test (command output pasted).
4. DoD 4 (same as DoD 1): read.
5. DoD 5 (same as DoD 2): read.
6. DoD 6 (same as DoD 3): test.

Evidence to collect: the log excerpts, factoryd.json pid before and after, `/api/factoryd` responses, the screenshots and ARIA snapshots, and the final `pnpm -r test` summary line. Afterwards, run `cleanup.sh` and confirm the port is free and the user's 4747 factoryd pid is unchanged.

<!-- factory:end run 80 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 70922698-8b52-49e1-a694-f6c5786faee3:
Changed: factoryd now watches its dist folders and restarts itself onto a newer build. It does this through the same `factory restart` path, once no step is running. The web app shows a notice while a newer build waits. It is committed on the branch as 5bfad74.

- **Config:** the global config has a new `restartOnNewBuild` key, default true. factoryd reads it live from config.yml.
- **Build watcher (`packages/daemon/src/build-watcher.ts`, new):**
  - It polls the newest mtime under `packages/{daemon,core,web}/dist` every 30 s, ignoring `.tsbuildinfo`.
  - A newer mtime logs `newer build on disk` once and marks the build pending.
  - Once the mtime has stayed unchanged for 10 s, the key is on and nothing is running, it logs `restarting onto newer build` and spawns a detached `cli.js restart --wait-timeout 30s`.
  - Only one restart request is in flight at a time. A child that exits non-zero clears the flag and logs a warning.
- **Restart and detach helpers:** `restart.ts` exports `isIdle(home)`, which uses the same read-only check as `factory restart`. `detach.ts` exports `spawnDetachedCli`.
- **HTTP:** new `GET /api/factoryd` returns `{version, build:{pending, detectedAt, autoRestart, restarting}}`. The SSE hub gained `broadcast`, and the server gained `publishBuildStatus`, which pushes a `factoryd` message to open streams.
- **Web:**
  - `fetchFactorydStatus` loads the status on each stream open, and a `factoryd` SSE handler keeps it current.
  - `BuildNotice` renders a `role=status` element with class `build-notice`, in the auto-restart or auto-restart-off wording from the plan.
  - A failed status load shows no banner.
- **Docs:** I updated systemArchitecture.md (factoryd/CLI section, HTTP routes, web notice), repoStructure.md and factory-design.md. The design note records the config key and the mtime-over-git-sha choice. It sits in the Concurrency bullet, which is a slightly awkward home.

DoD items 4 to 6 repeat items 1 to 3, so they are covered by the same work.

I made no plan departures.

The watcher is not set up in a hidden way: `startFactoryd` accepts a `buildWatcher` override for poll and settle times, dist roots, the idle check and the restart request.
Verified: I ran the checks below through `save_check`. Typecheck exited 0. The narrow tests exited 0. The full `pnpm -r test` exited 0.

**Full `pnpm -r test` result lines:**

- web: 30 files, 379 tests passed.
- core: 45 files passed and 1 skipped; 1063 tests passed and 3 skipped.
- daemon: 28 files, 281 tests passed.

**New tests:**

- **Core:** a schema test for `restartOnNewBuild`.
- **Build watcher:** a test for each plan case (no change, log once, settle, idle, not idle, config off, failed child, single request, missing dist, `newestMtime`).
- **Detach:** a test that `spawnDetachedCli` passes the right command and args and detaches the child.
- **HTTP:** route tests for `/api/factoryd` and for the `factoryd` SSE push.
- **Web:** component tests for `BuildNotice` and hook tests for loading the status and following the stream message.

**Not verified:** none of the live scenarios (1 to 6 in the verification plan) was run. They need the verify-factory scratch factoryd and are left to the verify step. That means the real restart, the screenshots and the pid-before-and-after evidence do not exist yet.
Left: The live checks from the verification plan are still to do, through verify-factory:

- an idle restart onto a touched dist file;
- a restart that waits for a running step;
- `restartOnNewBuild: false` in config.yml;
- the settle behaviour;
- a manual `factory restart` against the scratch home;
- the signin-persistence journey;
- the stream reconnect after a restart.

Run `cleanup.sh` afterwards and confirm port 4747 is untouched. Nothing is running in the background.
Evidence: typecheck.log: `pnpm -r exec tsc --noEmit` across all packages, exit 0.
narrow-tests.log: core config tests, daemon build-watcher, live-routes, detach and restart tests, and the full web tests, exit 0.
full-tests.log: the full `pnpm -r test` run with the per-package summary lines, exit 0.

Review of run 80 by opus: nothing blocks merging
The review found no blocking problems: the self-reload meets all four acceptance criteria and has live evidence, and the docs are updated. Two things should be settled: an automatic restart onto a build that cannot start leaves no factoryd running, and a failing restart child is respawned every 30 s with no backoff. The daemon tests also run a real build watcher on the repo's dist folders because the new test override is never used.

Evidence for run 80: 15 pass, 1 fail
Failing: check 6
Run page: http://127.0.0.1:4747/p/factory/t/TASK-56?run=80

Fix round 2 (human comment), session 70922698-8b52-49e1-a694-f6c5786faee3:
Changed: All three review points are fixed and committed as 9a6a4fa.

1. **Restart onto a broken build.** Before spawning the restart, the watcher now runs `cli.js help` from the build on disk (`checkBuildStarts`). That loads every module factoryd needs.
   - If it fails, factoryd logs an error and does not restart. The old factoryd keeps running.
   - `BuildStatus` has a new `error` field. It appears in `/api/factoryd` and in the SSE message.
   - The web notice appends "Automatic restart failed and will be retried: <reason>".
   - A restart child that exits non-zero sets the same error.
   - This check only catches a build that fails to load. A start failure that happens later (for example a port conflict) is not covered.
   - If the old factoryd has already stopped by then, nothing is left to show the error. The restart child's output goes to `logs/factoryd.out`.
2. **Backoff.** After a failed start check or a failed restart child, the next attempt waits 1 minute, then 2, doubling up to 30 minutes. A newer build resets the wait and clears the error.
3. **Test daemons.** `startFactoryd` no longer starts the build watcher unless `watchBuild: true` is passed. Only the CLI `start` path passes it. Test overrides take effect only with `watchBuild` on. The `Factoryd` object still has a `buildWatcher`, which stays idle when not started.

I updated systemArchitecture.md for the start check, the error field, the backoff and the start-only wiring.
Verified: Typecheck and the full `pnpm -r test` both exited 0 (saved logs). Test counts were web 379, core 1063 passed and 3 skipped, daemon 285.

New daemon tests:
- A failing restart child records the error and backs off with doubling delays: no retry at 59 s, a retry at 60 s, none at 179 s, then a retry.
- A build that fails the start check is not restarted onto, and the error is reported. It retries after the backoff.
- A newer build resets the error and the backoff.
- A real `startFactoryd` with a newer dist file makes no restart request by default, and exactly one with `watchBuild: true`.

I ran the real `checkBuildStarts` against the freshly built daemon dist by hand. It returned undefined, meaning the build starts. I did not test the failing branch against a deliberately broken dist.
Left: The live checks from the original verification plan (scenarios 1 to 6) are still for the verify step.
Evidence: round-2/round-2/typecheck.log: `pnpm -r exec tsc --noEmit`, exit 0.
round-2/round-2/full-tests.log: full `pnpm -r test` with per-package summary lines, exit 0. (The save tool nested the `round-2` folder inside the round-2 evidence folder.)

Review of run 80 by opus: nothing blocks merging
The round-2 diff deals with the earlier review's main concerns. A `cli.js help` start check now runs before factoryd stops itself, failed restarts back off from 1 min doubling to 30 min, and only the CLI `start` path runs the build watcher, so test daemons no longer touch the real dist folders. What remains is minor: no test covers the args of the restart the watcher spawns, the new failure paths were not observed live, and a stale doc comment and a hardcoded fallback object are still there. Nothing blocks the merge.

Evidence for run 80: 18 pass, 1 fail
Failing: check 9
Run page: http://127.0.0.1:4747/p/factory/t/TASK-56?run=80
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-02T08:08:58Z

---

Seen 2026-12-02 while checking TASK-54: after the TASK-54 merge, `factory restart` brought factoryd back up on the old code. Nobody had rerun `pnpm -r build`, so packages/*/dist was still from 22:18 local the night before. The version factoryd logs comes from git (`2a8f45c-dirty`), so it looked current. Detecting a newer build only helps once something actually builds after a merge. Either this task or the merge step should run the build, or factoryd should compare the dist build time with HEAD and warn when dist is older.

---

author: factory
created: 2026-12-13T06:46:03Z

---

executor: factory
run: 80
plan: waiting for approval

---

author: factory
created: 2026-12-13T06:54:36Z

---

executor: factory
run: 80
plan: approved by web

---

author: factory
created: 2026-12-13T06:54:37Z

---

executor: factory aa87260-dirty
run: 80
starting: implement

---

author: factory
created: 2026-12-14T00:05:37Z

---

executor: factory
run: 80
sent back by: web
fix round: 2
comment: problems to fix: 
An automatic restart onto a broken build leaves no factoryd running, and the operator is not told
A restart child that keeps failing is respawned on every poll with no backoff 
Every factoryd that the test suite starts runs a real build watcher on the repo's real dist folders with the real restart spawner ·

---
<!-- COMMENTS:END -->
