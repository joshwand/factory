---
id: TASK-98.5
title: Screenshot script should regenerate every docs image from real run fixtures
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:12Z'
updated_date: '2026-12-21T08:20:02Z'
labels: []
dependencies: []
references:
  - .claude/skills/verify-factory/SKILL.md
  - packages/core/src/engine/__fixtures__/run-37/run-37.ts
parent_task_id: TASK-98
ordinal: 108000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The web app guide needs screenshots, and they must be refreshable after UI changes without a paid agent run. User decision (2026-12-11): load recorded output from real runs (like packages/core/src/engine/__fixtures__/run-37/) into a scratch factoryd store rather than run agents live. The fixtures must come from real runs, not hand-made data. The verify-factory skill (.claude/skills/verify-factory/) already launches a scratch factoryd and drives it with headless Playwright; reuse it rather than building a second launcher.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 One command launches a scratch factoryd, loads real run fixtures so the board, plan review, a waiting operator question, the evidence page, the runs view and a blocked run with Abort and Retry are all on screen, writes named PNGs to docs/images/, and cleans up
- [x] #2 The script never touches ~/.factory or the factoryd on port 4747
- [x] #3 Running the script twice produces images of the same pages at the same size
- [ ] #4 Any fixture data added for this task is recorded from a real run, and the task notes say which run each fixture came from
- [x] #5 How to run the script is documented in docs/ (or the contributor notes in the README)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 90 verification plan

### Implementation plan

**Finding that shapes the plan.** The run-37 fixture named in the task is not recorded from a real run. Its header says it was built by hand from a mockup, and it holds in-memory report objects, not store rows. It cannot satisfy criterion 4 (fixtures recorded from a real run). So this plan records new fixtures once from real scratch runs, commits them, and replays them for free on every screenshot refresh. I could not run commands while planning, so the implementer must confirm the on-disk run layout in step 1 before relying on the fixture format below.

**Design to record in `_memory/knowledgeBase/designs/factory-design.md`, with rejected alternatives in the same section:**

- Chosen: record once from scratch runs of the verify-factory seeds (`plain`, `question`, `blocked`, plus one run left at awaiting-plan), then replay into a scratch store.
- Rejected: run agents on every refresh (the user decided against it, and it costs money each time).
- Rejected: hand-built data like run-37 (not real).
- Rejected: copy rows out of the user's `~/.factory` (AC 2 forbids touching it, and it would put private project data in a public docs repo).

**Steps, in order:**

1. **Confirm the run layout.** Read `packages/core/src/store/migrations.ts` and `store.ts`, `evidenceOutputDir` and the run paths in core, and `packages/daemon/src/http/evidence.ts` and `api-routes.ts`. List exactly what the web app reads for a run: store rows (`projects`, `task_snapshots`, `runs`, `steps` and their saved outputs, `questions`, `decisions`, `evidence_results`, `events` if the UI needs them), the evidence folder files, and the git branch or worktree the diff view reads. Also check what the engine does at daemon start with runs in parked states (awaiting-plan, awaiting-human, blocked, waiting on a question). The replay must not wake any of them or start an agent.
2. **Fixture format.** Put the recording under a committed folder, for example `.claude/skills/verify-factory/fixtures/<name>/`. It holds JSON dumps of the rows above (no machine paths or tokens; paths stored as placeholders the loader fills in), the evidence files, and either the small project folder (backlog task files, `factory.yml`) or a script that rebuilds it. Add a `README` in the folder listing, for each fixture, the run it came from (date, scratch run id, seed kind, model, cost). Those lines go into the task notes too (AC 4).
3. **Recorder.** Add a script beside the skill's scripts (for example `record-fixture.sh`) that uses `launch.sh`, `seed-agent-task.sh` and the existing journeys' helpers to produce the five states: a `plain` run taken to awaiting-human (gives the evidence page, with review and verify output in the current report shapes), a `question` run waiting on the operator, a `blocked` run (free), a run parked at awaiting-plan (plan review), and a mix of ordinary board cards. It then exports the rows and files with read-only sqlite and file copies, scrubs the scratch root path, and runs `cleanup.sh`. This is the only part that spends money: about $0.2 for `plain`, about $0.1 to $0.2 for `question`, a small plan-step cost for awaiting-plan, $0 for `blocked`, so about $0.5 to $0.8 in total, once. Run it once during implementation and commit the output. The recorder is not part of the refresh command.
4. **Loader.** Add a small Node script (for example `packages/daemon/scripts/load-fixture.mjs` or a core helper) that opens the scratch `state.db` through `@factory/core`'s `Store` (so migrations and the schema version are respected), refuses any home that is `~/.factory`, inserts the fixture rows with ids remapped, and copies the evidence files into the scratch home. It runs while the daemon is stopped, then the daemon starts. Add a unit test for the loader's guard and row mapping.
5. **Refresh command.** Add `.claude/skills/verify-factory/scripts/screenshots.sh` (and a `drive.py` journey `docs-screenshots` that it calls). Order: `launch.sh --no-build` or with build behind a flag, which creates the scratch project and port; stop the daemon; load the fixture; restart it through the scratch home; `doctor.sh`; drive the pages; write PNGs; `cleanup.sh` in a trap so it also runs on failure. It reuses `Run`, `Page` and `with_browser` from `drive.py` and does not build a second launcher. Named PNGs go to `docs/images/`, for example `board.png`, `plan-review.png`, `operator-question.png`, `evidence-page.png`, `runs.png`, `blocked-run.png`. The pages: board, task page of the awaiting-plan run (Plan actions group), the task page with the open question and reply form, the task page's Evidence section of the finished run, `/runs`, and the blocked task page with the `Blocked run actions` group (Abort and Retry).
6. **Same size twice (AC 3).** Use the fixed `VIEWPORT` (1440 by 900) already in `drive.py`, a fixed device scale factor and reduced motion, wait for a stable element per page instead of fixed sleeps, and capture with explicit rules (full page for pages with a defined end, otherwise a `focus` crop). Avoid anything that depends on the clock, such as relative times ("2 minutes ago") or the Elapsed column of a live run: fixture timestamps are fixed and the page's relative text is either absent or masked. Write each PNG to a temp file and move it into `docs/images/` only after the whole set succeeds, so a failed run leaves the old images alone. Print each image's pixel size at the end.
7. **Safety (AC 2).** Reuse `vf_guard_home` and the port 4747 guard from `lib.sh`. The loader and the screenshot script never read or write `~/.factory`, and never pass a port 4747. Add the same refusal to the new scripts and cover it with the no-cost `test-isolation.sh` style test (a scratch home set to `~/.factory` is refused).
8. **Docs (AC 5).** Create `docs/screenshots.md` (the `docs/` folder does not exist yet; the sibling tasks TASK-98.1 and TASK-98.6 will add other files there) with: prerequisites (pnpm install, built workspace, Python `playwright` with chromium), the one command, where images land, how to re-record a fixture, and the cost note. If a root `README.md` exists, add one line pointing to it under a contributor heading.
9. **Memory and skill docs.** Update `.claude/skills/verify-factory/SKILL.md` (Helpers table, new script and fixture folder), `_memory/basicTruths/repoStructure.md` (the skill's new scripts and fixture folder, `docs/`, `docs/images/`), and `_memory/basicTruths/systemArchitecture.md` only if a core or daemon module was added (otherwise record why no change). Add the design section from above to `factory-design.md`.
10. **Tests and run.** Run the narrow tests (loader test, `test-isolation.sh`), run the refresh command twice, commit `docs/images/*.png`, then `pnpm -r test` once at the end and paste the summary line in the task notes.

**Question for the operator (assumption in this plan, stated so it can be changed at approval):** the fixtures are recorded from fresh scratch agent runs (about $0.5 to $0.8 once, Haiku models) rather than exported from your own `~/.factory` history. If you prefer a specific past run from your store, tell me which and I will replace step 3 with a one-time scrubbed export.

### Verification plan

### Scenarios

1. **Refresh from a clean checkout.** One command regenerates every docs image.
   1. Run `doctor.sh` and the port 4747 check first to record the user's daemon pid.
   2. Run the screenshot command from the repo root.
   3. Watch it launch the scratch factoryd, load the fixture, drive the pages, write PNGs to `docs/images/` and clean up.
   4. Confirm exit code 0 and the scratch root and state file are gone.
2. **Each page is on screen.** Board, plan review (Plan actions group), waiting operator question with the reply form, evidence page, runs view, blocked run with Abort and Retry.
   1. Open each PNG and view it.
   2. Check each against the ARIA snapshot or text handles from SKILL.md (`Plan actions`, `Your reply`, `region Evidence`, `table.runs`, `Blocked run actions`).
3. **Run twice.** Same pages at the same size.
   1. Run the command twice, keeping both sets.
   2. Compare file names and pixel dimensions with `file` or `sips`.
4. **Failure and empty cases.** A failing step must not corrupt the docs.
   1. Make a page check fail (for example point the script at a fixture missing the blocked run).
   2. Confirm the command exits non-zero, `cleanup.sh` still ran, and the previous `docs/images/` files are untouched.
5. **Safety.** The user's instance is never touched.
   1. Run with `FACTORY_HOME=~/.factory` exported and with `FACTORY_PORT=4747`; both must be refused with a message.
   2. Check the user's factoryd pid on 4747 is unchanged before and after, and that `~/.factory` file times did not change (list names only, never print `factoryd.json`).
6. **Recorder (one-time, spends money).** Re-record produces real fixtures.
   1. Run the recorder with the scratch daemon and its seeds.
   2. Check each fixture's source record (run id, seed, model, cost) against `state.db` read-only.

### Expected methods

Numbering is as in the task; no criteria are added, removed or amended.

- AC 1 (one command, all six pages, named PNGs, cleans up): observed. Run the command, view each PNG, and show the log and the cleanup confirmation (`lsof` on the scratch port prints nothing, the scratch root is gone). Exercised through the verify-factory skill (launch, drive, cleanup) in the real app.
- AC 2 (never touches `~/.factory` or port 4747): observed for the refused-home and refused-port runs and the before/after pid check on 4747; read for the guard code in the new scripts; test for the isolation test case.
- AC 3 (twice, same pages, same size): observed. Two runs, then a table of file names and pixel sizes for both sets; test if a size-comparison check is added to the script.
- AC 4 (fixtures from a real run, task notes name the run): read. Check the fixture README and the task notes against the recorder's log and a read-only `sqlite3` query of the recording's source run; confirm no hand-written rows (diff of the fixture folder shows only recorder output).
- AC 5 (how to run is documented): read. Follow `docs/screenshots.md` literally from a fresh shell and confirm the command works as written.
- DoD 1 (basicTruths reviewed): read. Diff of `repoStructure.md` and `systemArchitecture.md`, or the recorded reason.
- DoD 2 (factory-design reconciled): read. The design section with the rejected alternatives, or the recorded reason.
- DoD 3 (tests): test. Narrow tests (loader test, `test-isolation.sh`) first, then `pnpm -r test` once at the end; paste the summary line.

### Nearby features to re-check

- `drive.py journeys` still lists and runs `board`, `runs` and `blocked-run` unchanged.
- `launch.sh`, `doctor.sh` and `cleanup.sh` behave as before (the new script only calls them).
- A fixture-loaded task page still renders the Evidence section and the Diff view without an `.error-banner`; the page-wide health lines in the drive log show no console errors.
- The daemon did not start an agent for any loaded run (no new rows in `steps`, cost stays $0 during the refresh).

### Cost

The refresh itself costs $0. The one-time recording during implementation is about $0.5 to $0.8 in total (under the $2 allowance). Verification of the recorder, if re-run once, costs about the same. Planned live spend: at most about $0.8 per session, within the $2 allowance.

<!-- factory:end run 90 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session d922831d-670f-4972-a1b1-cde681baa137:
Changed: One command, `.claude/skills/verify-factory/scripts/screenshots.sh [--no-build]`, now regenerates all six docs images in `docs/images/`: board, plan-review, operator-question, evidence-page, runs and blocked-run. It launches a scratch factoryd, loads a recorded fixture, drives the pages and cleans up. It costs $0 because no agent runs.

- **Fixture:** committed in `.claude/skills/verify-factory/fixtures/docs/` (`rows.json`, evidence files, `project.tar.gz`). It was recorded once from real Haiku scratch runs, for $0.34 in total. `SOURCES.md` there names each run:

  | Task | Run | State | Cost |
  |---|---|---|---|
  | TASK-7 `plain` | 1 | awaiting-human, evidence page | $0.26 |
  | TASK-8 `question` | 2 | waiting on a question | $0.03 |
  | TASK-9 `no-criteria` | 3 | awaiting-plan | $0.04 |
  | TASK-10 `blocked` | 4 | blocked | $0.00 |

  The scratch recording run was `20261218-211431-73578` (factory commit `f040efe`). The task notes should quote this table for AC 4.
- **Export and load code:** `packages/daemon/src/fixture.ts`, a `fixture-cli.ts` entry point and a unit test. It refuses `~/.factory`, and refuses to write a fixture that still contains a machine path.
- **`record-fixture.sh` and `record-fixture.py`:** record the fixture from real runs.
- **`drive.py`:** a new `docs-screenshots` journey. The browser clock is fixed and motion is reduced.
- **`test-isolation.sh`:** guard cases added.
- **Docs and memory:** `docs/screenshots.md`, a README docs-index line, SKILL.md, `repoStructure.md`, `systemArchitecture.md`, and a new section 9.1 in `factory-design.md` with the rejected alternatives. This covers DoD 1 and 2.

Deviations from the plan:
- The loader keeps the recorded run ids instead of remapping them, and it refuses a store that already has runs.
- The project is stored as `project.tar.gz` rather than a rebuild script, so the diff view has the real branches.
- The `question` seed asked its question during the plan step. That run therefore needed no plan approval, and the recorder handles both orders.

Work is committed as b05872c.

**One thing to decide:** the recorded evidence shows the machine account name "josh" (an `ls -l` line, "1 josh wheel", in the evidence image and fixture files). I recorded it as a known limit in design section 9.1 rather than editing recorded output.
Verified: - **AC 1, all pages and cleanup:** ran `screenshots.sh --no-build` twice, both exit 0. I viewed the PNGs. Each page shows its handle: Needs you strip, Plan actions, Your reply, Evidence region, runs table, and Blocked run actions with Abort and Retry. I did not view the final evidence-page PNG, which was cropped to the Evidence region after I had looked at the full-page version. I checked its size only (1084x1070). `/tmp/verify-factory/runs` and `/tmp/verify-factory/state` were empty afterwards.
- **AC 2, user's instance untouched:** `test-isolation.sh` passes, including refusal of `FACTORY_HOME=~/.factory`, `FACTORY_PORT=4747` and the fixture CLI on `~/.factory`. The user's factoryd pid on 4747 was 15574 before and after. I did not print `factoryd.json`. I did not hand-check that file times in `~/.factory` were unchanged.
- **AC 3, same pages at the same size:** both runs gave byte-identical files (`cmp`), sizes (width x height):

  | Image | Size |
  |---|---|
  | board | 1440x1577 |
  | plan-review | 1440x2133 |
  | operator-question | 1440x1531 |
  | evidence-page | 1084x1070 |
  | runs | 1440x900 |
  | blocked-run | 1440x1266 |
- **Agent starts during replay:** the page-health lines show no error banners or HTTP errors. I did not run a query to confirm that no `steps` rows or cost were added during the refresh.
- **AC 4, real fixtures:** the fixture was written only by the recorder, which refuses to keep machine paths. I did not run a `sqlite3` check against the recording after the fact, because its scratch store was removed.
- **Tests:**
  - Saved a `typecheck` run (log `typecheck-and-pnpm-r-test.log`). Its first full `pnpm -r test` failed in core `engine.test.ts` ("starts a verify round after a review round when the cap leaves one"). It passed on rerun and in the final full run, so I judge it flaky, but I did not investigate the cause. That first log's `pnpm -r typecheck` ran before the failing test step, and I did not re-check its exit separately.
  - Final `pnpm -r test` passed: web 402 passed; core 1109 passed, 3 skipped; daemon 303 passed. That includes the new `fixture.test.ts` with 6 tests.
  - Daemon typecheck passed.
- **Failure case (scenario 4):** I did not run the failing-page case ("point the script at a fixture missing the blocked run"). Only the code path exists: images are copied to `docs/images/` only after all six pages succeed.
- **AC 5, docs read literally:** I did not follow `docs/screenshots.md` from a fresh shell. I ran the same commands it lists.
Left: - Optional: confirm the "josh wheel" account-name leak is acceptable in the committed evidence image and fixture files, or decide whether to scrub it and re-record.
- The `/tmp/docs-img-try` and `/tmp/run1` scratch folders from my test runs are still in `/tmp`.
- No background commands are left running.
Evidence: record-fixture.log: the one-time recording from real agent runs, ending exit 0 (the earlier crashed attempts were overwritten).
screenshots-run1.log: first full refresh, which wrote the six PNGs and cleaned up.
screenshots-run2.log: second refresh with identical output.
test-isolation.log: no-cost isolation test, including the refusals of ~/.factory and port 4747.
typecheck-and-pnpm-r-test.log: first full test run, which failed on the core engine test noted above.
core-engine-test-rerun.log: core engine.test.ts rerun, which passed.
daemon-test-and-typecheck.log: daemon tests and typecheck, which passed.
pnpm-r-test-final.log: final full `pnpm -r test`, which passed.

Review of run 90 by opus: blocks merging
The screenshot pipeline works: one command replays a recorded fixture into a scratch factoryd, writes six identical PNGs on repeat runs, and refuses ~/.factory and port 4747. One bug blocks the merge. If a verify-factory session from the same checkout is already running, launch.sh refuses to start, and the EXIT trap in screenshots.sh (and in record-fixture.sh) then runs cleanup.sh, which stops that other session's daemon and deletes its scratch root. Smaller gaps: no guard stops the daemon from starting paid agents during a refresh, the path scrubbing misses /private/tmp, the new design section sits under the wrong heading, and the task notes are unchecked.

Fix round 2 (review), session d922831d-670f-4972-a1b1-cde681baa137:
Changed: - **Problem 1 (destroyed sessions):** `screenshots.sh` and `record-fixture.sh` now export their own temporary `VERIFY_FACTORY_STATE`. Their exit cleanup therefore only touches the instance they started, and never another session of the same checkout. `test-isolation.sh` checks both scripts for it.
- **Problem 2 (replay cost):** the `docs-screenshots` journey now fails unless `/api/runs` matches `rows.json` exactly (same run ids and states). It also fails unless the total cost equals the recording. A fixture missing a run, which makes the daemon start its own, now fails the refresh.
- **Problem 3 (`/private` leak):**
  - `exportFixture` replaces the real-path forms (`/private/tmp/...`) of home, project and root before the plain forms.
  - `LEAK_PATTERNS` now includes `/private/tmp/`.
  - I added a unit test for the real-path case, which only exercises it where the temp dir sits behind a symlink (macOS).
  - I fixed the `/private@FACTORY_HOME@` text in the three committed `verify-*.log` evidence files with the same replacement instead of re-recording.
- **Problem 6 (design section):** section 9.1 moved to the end of section 9, before section 10.
- **Problem 4 (task notes):** the source runs are listed below.

  | Seed kind | Task | Run id | State | Models | Cost |
  |---|---|---|---|---|---|
  | plain | TASK-7 | 1 | awaiting-human | claude-haiku-4-5, claude-haiku-4-5-20251001 | $0.26 |
  | question | TASK-8 | 2 | awaiting-human | claude-haiku-4-5 | $0.03 |
  | no-criteria | TASK-9 | 3 | awaiting-plan | claude-haiku-4-5 | $0.04 |
  | blocked | TASK-10 | 4 | blocked | none | $0.00 |

  All four come from scratch recording run `20261218-211431-73578` (factory commit `f040efe`, 2026-12-18); the total is $0.34. Test summary lines: `Test Files 30 passed (30)`; `Tests 304 passed (304)` for daemon, `Tests 1109 passed | 3 skipped (1112)` for core, `Tests 402 passed (402)` for web. Daemon went from 303 to 304 tests because of the new real-path test.
- **Problem 7 (UI defects):** I did not fix the clipped "waiting" chips on `board.png` or the `runs.png` label showing TASK-8 as "Ready for review". Both are web app bugs outside this task, and I can't create tasks. They need follow-up tasks, and the images need a refresh once the web app is fixed.
Verified: - **Concurrent session (problem 1):**
  - I started a separate scratch session (`launch.sh`), then ran the documented command `screenshots.sh` with no flags while it was up.
  - That run finished with exit 0.
  - `doctor.sh` still passed all checks for the other session, and `cleanup.sh` then stopped it cleanly.
- **Replay check (problem 2):** the documented run logged `PASS the daemon holds exactly the recorded runs` and `PASS no agent ran during the replay: cost equals the recording - 0.3393274 vs 0.3393`.
- **Images:** `git status --short docs` was empty after the documented run, so the images are byte-identical to the committed ones.
- **Existing journeys:** `runs` and `blocked-run` passed against a seeded instance. `board` failed once only because I had seeded a blocked run first, which breaks its "no Needs you strip" check. It passed on a fresh instance. This was run in the same-checkout session, not a separate shell.
- **Checks:**
  - `test-isolation.sh` passed.
  - Daemon typecheck, `pnpm -r build` and the full `pnpm -r test` all passed in one run, with the counts above.
- **Not done:**
  - I did not check the `/private` case on Linux.
  - I did not re-record the fixture, so the `/private` scrub of the committed evidence files was a text replacement.
  - I did not rerun the `/private` scrubbing against a fresh recording.
  - I did not run the `task-page`, `project-pill` or `signin-persistence` journeys.
- **Commit:** work is committed on the branch.
Left: - The two web app defects from problem 7 need follow-up tasks, then `screenshots.sh` has to be re-run to refresh the images.
- Optional: confirm the "josh wheel" account name in the recorded evidence is acceptable.
- No background processes are left running.
Evidence: round-2/test-isolation.log: the isolation test, now also checking that both scripts use their own state file.
round-2/typecheck-build-test.log: daemon typecheck, build and full `pnpm -r test`, all passed.
round-2/screenshots-documented-command.log: the documented `screenshots.sh` run, with the replay checks passed and the images written, while another scratch session was running.
round-2/other-session/: logs and ARIA snapshots from the runs, blocked-run and board journeys against the separate session.
round-2/board-session/: logs from the board journey on a fresh instance, which passed.

Fix round 3 (failed verify), session d922831d-670f-4972-a1b1-cde681baa137:
Changed: No code change this round, so there is nothing new to commit. The failing test is a flake that depends on machine load. I found no cause in this change.
Verified: - **Cause:** the failing test, `engine-host.test.ts` "approves the plan when the operator moves the task to the active status by hand", spawns the real `backlog` CLI, which reported "TASK-1 is being modified by another process". The machine was heavily loaded by other sessions: load average 16 to 27, with other worktrees' test runs and a Python process at 94% CPU.
- **Not from this change:** my diff against the base commit only adds three new daemon files (`fixture.ts`, `fixture-cli.ts`, `fixture.test.ts`) and edits the verify-factory skill, docs and memory files. Nothing in the engine host or the backlog adapter changed. No process of mine from this worktree is still running.
- **Repeat runs:** `engine-host.test.ts` passed 13/13 on each of 4 consecutive runs. The loop's 5th pass was cut off by the tool's time limit. That log shows no exit code, so I only count the 4 completed passes.
- **Unlucky full run:** one plain `pnpm -r test` run failed in core's `concurrency.test.ts`, `adapter.integration.test.ts`, `resume.test.ts` and `engine.test.ts`. These are all slow, backlog-CLI-based tests that took 34 to 178 s under the load. The daemon file from the reviewer's failure was not among them.
- **Clean run:** a full run with the packages one at a time, `pnpm -r --workspace-concurrency=1 test`, exited 0 even though the load average stayed at 14 to 16:
  - core: 46 files passed, 1 skipped; 1109 tests passed, 3 skipped
  - web: 32 files, 402 tests passed
  - daemon: 30 files, 304 tests passed
Left: If the verify step runs `pnpm -r test` while other sessions load the machine, it can hit this same flake again. The fix would be in the backlog adapter's lock-collision retry, in engine-host and adapter tests, or in the verify step running packages one at a time. That is outside this task, so I changed none of it. I did not weaken or skip any test.
Evidence: round-3/engine-host-test-x5.log: repeat runs of the failing test file. 4 passes of 13 tests each; the loop was cut off during the 5th, so the log has no exit code.
round-3/pnpm-r-test.log: one full run that failed in core backlog-CLI tests under load (exit 1).
round-3/pnpm-r-test-serial.log: full `pnpm -r --workspace-concurrency=1 test`, all packages passed (exit 0).

Fix round 4 (merge conflict), session d922831d-670f-4972-a1b1-cde681baa137:
Changed: I resolved the two merge conflicts and committed the merge as 852a949. Nothing else changed this round.
- **`README.md`:** the docs index now lists both `docs/workflow.md` (from the merged branch) and `docs/screenshots.md` (mine).
- **`_memory/basicTruths/repoStructure.md`:** the `docs/` entry now describes `workflow.md`, `screenshots.md` and `docs/images/`.
- No conflict markers remain.
Verified: With the merge committed, I ran `pnpm -r typecheck`, then `pnpm -r --workspace-concurrency=1 test`, then `test-isolation.sh` in one run. It exited 0.
- core: 1109 passed, 3 skipped.
- web: 402 passed.
- daemon: 304 passed.
- `test-isolation.sh`: all passed.

An earlier attempt this round failed with about 100 test timeouts in core while the machine load average was 17 or more. The merge touched no package code, and the rerun at a lower load passed, so I treat those as load timeouts. I did not rerun the screenshot refresh after the merge. The merge brought in only docs and memory files.
Left: 
Evidence: round-4/typecheck-test-isolation-rerun.log: typecheck, full serial tests and the isolation test after the merge, exit 0.
round-4/typecheck-test-isolation.log: the earlier run that timed out under machine load (exit 1).

Review of run 90 by opus: nothing blocks merging
The screenshot script, loader and recorded fixture meet the acceptance criteria as written, and I found no blocking bugs. Two points are left for the operator: the task notes have to name the source runs and the test summary line, which neither the diff nor verify can show, and the committed fixture and evidence image include the recording user's account name. One minor documentation fix (the width wording) and one minor gap in verification (no refresh on a later day) are noted.

Evidence for run 90: 14 pass, 0 fail
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.5?run=90

Fix round 5 (human comment), session d922831d-670f-4972-a1b1-cde681baa137:
Changed: The reviewer's "merge conflicts" comment was right: `feature/TASK-98` had moved on since my round 4 merge, because TASK-98.3 (configuration reference) landed. I merged it again and resolved the one conflict.
- **`_memory/basicTruths/repoStructure.md`:** the `docs/` entry now describes `workflow.md`, `configuration.md` and my `screenshots.md`, plus `docs/images/`.
- **`README.md`:** it auto-merged, and its docs index lists all three pages.
- **Merge commit:** the merge is committed, no conflict markers remain, and the branch now contains `feature/TASK-98`.
Verified: After the merge I ran `pnpm -r typecheck`, then `pnpm -r --workspace-concurrency=1 test`, then `test-isolation.sh` in one run. It exited 0.
- core: 1144 passed, 3 skipped
- web: 402 passed
- daemon: 304 passed
- `test-isolation.sh`: all passed

`git grep` finds no conflict-marker lines (`<<<<<<< `) in the tree. `git merge-base --is-ancestor feature/TASK-98 HEAD` confirms the branch is up to date with the feature branch as of now. I did not rerun the screenshot refresh, because the merge brought in only docs and tests.
Left: If `feature/TASK-98` moves again before the human merges, another merge may be needed.
Evidence: round-5/typecheck-test-isolation.log: typecheck, full serial tests and the isolation test after the second merge, exit 0.

Review of run 90 by opus: nothing blocks merging
The rebased branch has no leftover conflict markers, and the screenshot script, fixture loader, recorder and docs meet the acceptance criteria. Verify's evidence backs this: the script ran twice and produced byte-identical images, both guards refused, the failing case left the old images untouched, and the replay cost stayed at $0. Two minor issues remain: docs/screenshots.md says every image is 1440 px wide when the evidence image is 1084 px, and nobody has yet shown that the task notes name the fixture's source run.

Evidence for run 90: 13 pass, 0 fail
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.5?run=90

Fix round 6 (human comment), session d922831d-670f-4972-a1b1-cde681baa137:
Changed: The feature branch had moved again, because TASK-98.4 (the CLI reference) landed. I merged `feature/TASK-98` once more, resolved both conflicts and committed the merge. No conflict markers remain.
- **`README.md`:** the docs index now lists `configuration.md`, `workflow.md`, `cli.md` and my `screenshots.md`.
- **`_memory/basicTruths/repoStructure.md`:** the `docs/` entry now describes `workflow.md`, `configuration.md`, `cli.md`, `screenshots.md` and `docs/images/`.
Verified: I ran `pnpm -r typecheck`, then `pnpm -r --workspace-concurrency=1 test`, then `test-isolation.sh` in one run after the merge. It exited 0.
- core: 1144 passed, 3 skipped
- web: 402 passed
- daemon: 304 passed
- `test-isolation.sh`: all passed

`git grep` finds no conflict-marker lines. The working tree is clean, and `git merge-base --is-ancestor feature/TASK-98 HEAD` confirms the branch contains the feature branch as of now. I did not rerun the screenshot refresh, because the merge brought in only docs.
Left: The feature branch keeps receiving sibling docs tasks. Each new one touches the same README docs index and `repoStructure.md` line, so another merge may be needed if it moves again before this one is merged.
Evidence: round-6/typecheck-test-isolation.log: typecheck, full serial tests and the isolation test after the merge, exit 0.

Review of run 90 by opus: nothing blocks merging
I found no blocking problems. The screenshot command, its guards, the write-only-after-success behaviour, the clock and scale pinning, and the recorder-only fixture all match the acceptance criteria. Three minor items remain: a wrong width claim in docs/screenshots.md, a home guard that refuses only an exact ~/.factory match, and a leak scan that cannot see inside the compressed git objects of the project archive.

Evidence for run 90: 12 pass, 0 fail
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.5?run=90
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T15:47:40Z

---

executor: factory
run: 90
plan: waiting for approval

---

author: factory
created: 2026-12-19T05:04:46Z

---

executor: factory
run: 90
plan: approved by web

---

author: factory
created: 2026-12-19T05:04:48Z

---

executor: factory c7bf790-dirty
run: 90
starting: implement

---

author: factory
created: 2026-12-19T05:45:29Z

---

executor: factory
run: 90
blocked: verify
reason: the verify report says the test rerun ran `export PATH="$HOME/.asdf/shims:$PATH"; .claude/skills/verify-factory/scripts/test-isolation.sh; pnpm -r test`, but verify.tests is `pnpm -r test`

---

author: factory
created: 2026-12-20T01:19:48Z

---

executor: factory
run: 90
resumed by: web
from step: verify

---

author: factory
created: 2026-12-20T02:11:00Z

---

executor: factory
run: 90
blocked: fix
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-21T06:12:03Z

---

executor: factory
run: 90
resumed by: web
from step: verify

---

author: factory
created: 2026-12-21T07:14:39Z

---

executor: factory
run: 90
merge refused: conflict
detail: merge conflict in: _memory/basicTruths/repoStructure.md
files:
- _memory/basicTruths/repoStructure.md

---

author: factory
created: 2026-12-21T07:14:50Z

---

executor: factory
run: 90
sent back by: web
fix round: 5
comment: merge conflicts

---

author: factory
created: 2026-12-21T08:02:36Z

---

executor: factory
run: 90
merge refused: conflict
detail: merge conflict in: README.md, _memory/basicTruths/repoStructure.md
files:
- README.md
- _memory/basicTruths/repoStructure.md

---

author: factory
created: 2026-12-21T08:02:46Z

---

executor: factory
run: 90
sent back by: web
fix round: 6
comment: resolve merge conflicts

---

author: factory
created: 2026-12-21T08:19:56Z

---

executor: factory
run: 90
merged: 94a08f4b6c22048a5d49544951e1bdcb7e4b278d
branch: feature/TASK-98
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 90 (branch factory/TASK-98.5-r1) into feature/TASK-98 as commit 94a08f4b6c22048a5d49544951e1bdcb7e4b278d.

Round 1:
Changed: One command, `.claude/skills/verify-factory/scripts/screenshots.sh [--no-build]`, now regenerates all six docs images in `docs/images/`: board, plan-review, operator-question, evidence-page, runs and blocked-run. It launches a scratch factoryd, loads a recorded fixture, drives the pages and cleans up. It costs $0 because no agent runs.

- **Fixture:** committed in `.claude/skills/verify-factory/fixtures/docs/` (`rows.json`, evidence files, `project.tar.gz`). It was recorded once from real Haiku scratch runs, for $0.34 in total. `SOURCES.md` there names each run:

  | Task | Run | State | Cost |
  |---|---|---|---|
  | TASK-7 `plain` | 1 | awaiting-human, evidence page | $0.26 |
  | TASK-8 `question` | 2 | waiting on a question | $0.03 |
  | TASK-9 `no-criteria` | 3 | awaiting-plan | $0.04 |
  | TASK-10 `blocked` | 4 | blocked | $0.00 |

  The scratch recording run was `20261218-211431-73578` (factory commit `f040efe`). The task notes should quote this table for AC 4.
- **Export and load code:** `packages/daemon/src/fixture.ts`, a `fixture-cli.ts` entry point and a unit test. It refuses `~/.factory`, and refuses to write a fixture that still contains a machine path.
- **`record-fixture.sh` and `record-fixture.py`:** record the fixture from real runs.
- **`drive.py`:** a new `docs-screenshots` journey. The browser clock is fixed and motion is reduced.
- **`test-isolation.sh`:** guard cases added.
- **Docs and memory:** `docs/screenshots.md`, a README docs-index line, SKILL.md, `repoStructure.md`, `systemArchitecture.md`, and a new section 9.1 in `factory-design.md` with the rejected alternatives. This covers DoD 1 and 2.

Deviations from the plan:
- The loader keeps the recorded run ids instead of remapping them, and it refuses a store that already has runs.
- The project is stored as `project.tar.gz` rather than a rebuild script, so the diff view has the real branches.
- The `question` seed asked its question during the plan step. That run therefore needed no plan approval, and the recorder handles both orders.

Work is committed as b05872c.

**One thing to decide:** the recorded evidence shows the machine account name "josh" (an `ls -l` line, "1 josh wheel", in the evidence image and fixture files). I recorded it as a known limit in design section 9.1 rather than editing recorded output.
Verified: - **AC 1, all pages and cleanup:** ran `screenshots.sh --no-build` twice, both exit 0. I viewed the PNGs. Each page shows its handle: Needs you strip, Plan actions, Your reply, Evidence region, runs table, and Blocked run actions with Abort and Retry. I did not view the final evidence-page PNG, which was cropped to the Evidence region after I had looked at the full-page version. I checked its size only (1084x1070). `/tmp/verify-factory/runs` and `/tmp/verify-factory/state` were empty afterwards.
- **AC 2, user's instance untouched:** `test-isolation.sh` passes, including refusal of `FACTORY_HOME=~/.factory`, `FACTORY_PORT=4747` and the fixture CLI on `~/.factory`. The user's factoryd pid on 4747 was 15574 before and after. I did not print `factoryd.json`. I did not hand-check that file times in `~/.factory` were unchanged.
- **AC 3, same pages at the same size:** both runs gave byte-identical files (`cmp`), sizes (width x height):

  | Image | Size |
  |---|---|
  | board | 1440x1577 |
  | plan-review | 1440x2133 |
  | operator-question | 1440x1531 |
  | evidence-page | 1084x1070 |
  | runs | 1440x900 |
  | blocked-run | 1440x1266 |
- **Agent starts during replay:** the page-health lines show no error banners or HTTP errors. I did not run a query to confirm that no `steps` rows or cost were added during the refresh.
- **AC 4, real fixtures:** the fixture was written only by the recorder, which refuses to keep machine paths. I did not run a `sqlite3` check against the recording after the fact, because its scratch store was removed.
- **Tests:**
  - Saved a `typecheck` run (log `typecheck-and-pnpm-r-test.log`). Its first full `pnpm -r test` failed in core `engine.test.ts` ("starts a verify round after a review round when the cap leaves one"). It passed on rerun and in the final full run, so I judge it flaky, but I did not investigate the cause. That first log's `pnpm -r typecheck` ran before the failing test step, and I did not re-check its exit separately.
  - Final `pnpm -r test` passed: web 402 passed; core 1109 passed, 3 skipped; daemon 303 passed. That includes the new `fixture.test.ts` with 6 tests.
  - Daemon typecheck passed.
- **Failure case (scenario 4):** I did not run the failing-page case ("point the script at a fixture missing the blocked run"). Only the code path exists: images are copied to `docs/images/` only after all six pages succeed.
- **AC 5, docs read literally:** I did not follow `docs/screenshots.md` from a fresh shell. I ran the same commands it lists.
Left: - Optional: confirm the "josh wheel" account-name leak is acceptable in the committed evidence image and fixture files, or decide whether to scrub it and re-record.
- The `/tmp/docs-img-try` and `/tmp/run1` scratch folders from my test runs are still in `/tmp`.
- No background commands are left running.

Round 2:
Changed: - **Problem 1 (destroyed sessions):** `screenshots.sh` and `record-fixture.sh` now export their own temporary `VERIFY_FACTORY_STATE`. Their exit cleanup therefore only touches the instance they started, and never another session of the same checkout. `test-isolation.sh` checks both scripts for it.
- **Problem 2 (replay cost):** the `docs-screenshots` journey now fails unless `/api/runs` matches `rows.json` exactly (same run ids and states). It also fails unless the total cost equals the recording. A fixture missing a run, which makes the daemon start its own, now fails the refresh.
- **Problem 3 (`/private` leak):**
  - `exportFixture` replaces the real-path forms (`/private/tmp/...`) of home, project and root before the plain forms.
  - `LEAK_PATTERNS` now includes `/private/tmp/`.
  - I added a unit test for the real-path case, which only exercises it where the temp dir sits behind a symlink (macOS).
  - I fixed the `/private@FACTORY_HOME@` text in the three committed `verify-*.log` evidence files with the same replacement instead of re-recording.
- **Problem 6 (design section):** section 9.1 moved to the end of section 9, before section 10.
- **Problem 4 (task notes):** the source runs are listed below.

  | Seed kind | Task | Run id | State | Models | Cost |
  |---|---|---|---|---|---|
  | plain | TASK-7 | 1 | awaiting-human | claude-haiku-4-5, claude-haiku-4-5-20251001 | $0.26 |
  | question | TASK-8 | 2 | awaiting-human | claude-haiku-4-5 | $0.03 |
  | no-criteria | TASK-9 | 3 | awaiting-plan | claude-haiku-4-5 | $0.04 |
  | blocked | TASK-10 | 4 | blocked | none | $0.00 |

  All four come from scratch recording run `20261218-211431-73578` (factory commit `f040efe`, 2026-12-18); the total is $0.34. Test summary lines: `Test Files 30 passed (30)`; `Tests 304 passed (304)` for daemon, `Tests 1109 passed | 3 skipped (1112)` for core, `Tests 402 passed (402)` for web. Daemon went from 303 to 304 tests because of the new real-path test.
- **Problem 7 (UI defects):** I did not fix the clipped "waiting" chips on `board.png` or the `runs.png` label showing TASK-8 as "Ready for review". Both are web app bugs outside this task, and I can't create tasks. They need follow-up tasks, and the images need a refresh once the web app is fixed.
Verified: - **Concurrent session (problem 1):**
  - I started a separate scratch session (`launch.sh`), then ran the documented command `screenshots.sh` with no flags while it was up.
  - That run finished with exit 0.
  - `doctor.sh` still passed all checks for the other session, and `cleanup.sh` then stopped it cleanly.
- **Replay check (problem 2):** the documented run logged `PASS the daemon holds exactly the recorded runs` and `PASS no agent ran during the replay: cost equals the recording - 0.3393274 vs 0.3393`.
- **Images:** `git status --short docs` was empty after the documented run, so the images are byte-identical to the committed ones.
- **Existing journeys:** `runs` and `blocked-run` passed against a seeded instance. `board` failed once only because I had seeded a blocked run first, which breaks its "no Needs you strip" check. It passed on a fresh instance. This was run in the same-checkout session, not a separate shell.
- **Checks:**
  - `test-isolation.sh` passed.
  - Daemon typecheck, `pnpm -r build` and the full `pnpm -r test` all passed in one run, with the counts above.
- **Not done:**
  - I did not check the `/private` case on Linux.
  - I did not re-record the fixture, so the `/private` scrub of the committed evidence files was a text replacement.
  - I did not rerun the `/private` scrubbing against a fresh recording.
  - I did not run the `task-page`, `project-pill` or `signin-persistence` journeys.
- **Commit:** work is committed on the branch.
Left: - The two web app defects from problem 7 need follow-up tasks, then `screenshots.sh` has to be re-run to refresh the images.
- Optional: confirm the "josh wheel" account name in the recorded evidence is acceptable.
- No background processes are left running.

Round 3:
Changed: No code change this round, so there is nothing new to commit. The failing test is a flake that depends on machine load. I found no cause in this change.
Verified: - **Cause:** the failing test, `engine-host.test.ts` "approves the plan when the operator moves the task to the active status by hand", spawns the real `backlog` CLI, which reported "TASK-1 is being modified by another process". The machine was heavily loaded by other sessions: load average 16 to 27, with other worktrees' test runs and a Python process at 94% CPU.
- **Not from this change:** my diff against the base commit only adds three new daemon files (`fixture.ts`, `fixture-cli.ts`, `fixture.test.ts`) and edits the verify-factory skill, docs and memory files. Nothing in the engine host or the backlog adapter changed. No process of mine from this worktree is still running.
- **Repeat runs:** `engine-host.test.ts` passed 13/13 on each of 4 consecutive runs. The loop's 5th pass was cut off by the tool's time limit. That log shows no exit code, so I only count the 4 completed passes.
- **Unlucky full run:** one plain `pnpm -r test` run failed in core's `concurrency.test.ts`, `adapter.integration.test.ts`, `resume.test.ts` and `engine.test.ts`. These are all slow, backlog-CLI-based tests that took 34 to 178 s under the load. The daemon file from the reviewer's failure was not among them.
- **Clean run:** a full run with the packages one at a time, `pnpm -r --workspace-concurrency=1 test`, exited 0 even though the load average stayed at 14 to 16:
  - core: 46 files passed, 1 skipped; 1109 tests passed, 3 skipped
  - web: 32 files, 402 tests passed
  - daemon: 30 files, 304 tests passed
Left: If the verify step runs `pnpm -r test` while other sessions load the machine, it can hit this same flake again. The fix would be in the backlog adapter's lock-collision retry, in engine-host and adapter tests, or in the verify step running packages one at a time. That is outside this task, so I changed none of it. I did not weaken or skip any test.

Round 4:
Changed: I resolved the two merge conflicts and committed the merge as 852a949. Nothing else changed this round.
- **`README.md`:** the docs index now lists both `docs/workflow.md` (from the merged branch) and `docs/screenshots.md` (mine).
- **`_memory/basicTruths/repoStructure.md`:** the `docs/` entry now describes `workflow.md`, `screenshots.md` and `docs/images/`.
- No conflict markers remain.
Verified: With the merge committed, I ran `pnpm -r typecheck`, then `pnpm -r --workspace-concurrency=1 test`, then `test-isolation.sh` in one run. It exited 0.
- core: 1109 passed, 3 skipped.
- web: 402 passed.
- daemon: 304 passed.
- `test-isolation.sh`: all passed.

An earlier attempt this round failed with about 100 test timeouts in core while the machine load average was 17 or more. The merge touched no package code, and the rerun at a lower load passed, so I treat those as load timeouts. I did not rerun the screenshot refresh after the merge. The merge brought in only docs and memory files.

Round 5:
Changed: The reviewer's "merge conflicts" comment was right: `feature/TASK-98` had moved on since my round 4 merge, because TASK-98.3 (configuration reference) landed. I merged it again and resolved the one conflict.
- **`_memory/basicTruths/repoStructure.md`:** the `docs/` entry now describes `workflow.md`, `configuration.md` and my `screenshots.md`, plus `docs/images/`.
- **`README.md`:** it auto-merged, and its docs index lists all three pages.
- **Merge commit:** the merge is committed, no conflict markers remain, and the branch now contains `feature/TASK-98`.
Verified: After the merge I ran `pnpm -r typecheck`, then `pnpm -r --workspace-concurrency=1 test`, then `test-isolation.sh` in one run. It exited 0.
- core: 1144 passed, 3 skipped
- web: 402 passed
- daemon: 304 passed
- `test-isolation.sh`: all passed

`git grep` finds no conflict-marker lines (`<<<<<<< `) in the tree. `git merge-base --is-ancestor feature/TASK-98 HEAD` confirms the branch is up to date with the feature branch as of now. I did not rerun the screenshot refresh, because the merge brought in only docs and tests.
Left: If `feature/TASK-98` moves again before the human merges, another merge may be needed.

Round 6:
Changed: The feature branch had moved again, because TASK-98.4 (the CLI reference) landed. I merged `feature/TASK-98` once more, resolved both conflicts and committed the merge. No conflict markers remain.
- **`README.md`:** the docs index now lists `configuration.md`, `workflow.md`, `cli.md` and my `screenshots.md`.
- **`_memory/basicTruths/repoStructure.md`:** the `docs/` entry now describes `workflow.md`, `configuration.md`, `cli.md`, `screenshots.md` and `docs/images/`.
Verified: I ran `pnpm -r typecheck`, then `pnpm -r --workspace-concurrency=1 test`, then `test-isolation.sh` in one run after the merge. It exited 0.
- core: 1144 passed, 3 skipped
- web: 402 passed
- daemon: 304 passed
- `test-isolation.sh`: all passed

`git grep` finds no conflict-marker lines. The working tree is clean, and `git merge-base --is-ancestor feature/TASK-98 HEAD` confirms the branch contains the feature branch as of now. I did not rerun the screenshot refresh, because the merge brought in only docs.
Left: The feature branch keeps receiving sibling docs tasks. Each new one touches the same README docs index and `repoStructure.md` line, so another merge may be needed if it moves again before this one is merged.

Review: nothing blocked merging. I found no blocking problems. The screenshot command, its guards, the write-only-after-success behaviour, the clock and scale pinning, and the recorder-only fixture all match the acceptance criteria. Three minor items remain: a wrong width claim in docs/screenshots.md, a home guard that refuses only an exact ~/.factory match, and a leak scan that cannot see inside the compressed git objects of the project archive.
<!-- SECTION:FINAL_SUMMARY:END -->
