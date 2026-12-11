---
id: TASK-107
title: verify skill - ensure concurrent verify runs don't step on each other
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T03:40:00Z'
updated_date: '2026-12-11T04:55:09Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
make sure that every verify run uses a unique directory/port/etc. Now that we have multiple tasks running at once, we can't have them stepping on each other (as happened in TASK-82.7: "Another verify session (TASK-101) overwrote the shared /tmp/verify-factory/current.env and tore down my first scratch daemon, which cost about $0.1 of wasted agent spend. I relaunched with separate VERIFY_FACTORY_BASE and VERIFY_FACTORY_STATE.")
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 70 verification plan

### Implementation plan

Root cause: every verify run in every worktree defaults to the same state file, /tmp/verify-factory/current.env. A second session's launch is refused, or (when one run's cleanup deletes the file or a launch overwrites it) one run's doctor, drive and cleanup act on another run's daemon. The per-run root, home, port and evidence dir are already unique. The shared pieces are the state file, build.log, a port-pick race, and docs that name current.env.

1. lib.sh: make the default state file private to the checkout being verified. Set VF_STATE_FILE to `${VERIFY_FACTORY_STATE:-$VF_BASE/state/<key>.env}` where `<key>` comes from a small helper that combines the worktree directory name with a short checksum (cksum or shasum) of the absolute VF_REPO path. Each task runs in its own worktree, so concurrent sessions get different state files with no env setup, and later doctor, drive, cleanup and seed calls from the same worktree find their own run. An explicit VERIFY_FACTORY_STATE still overrides, and VERIFY_FACTORY_BASE is still honoured. Put any new literals (state dir name, lock dir name, lock timeout) in the constants block at the top.
2. lib.sh: stop two simultaneous launches picking the same port. Take an atomic `mkdir "$VF_BASE/locks/launch.lock"` (bounded wait, removed by a trap) around vf_pick_port through the start of factoryd, and have vf_pick_port also skip ports recorded in other state files under $VF_BASE/state. vf_guard_port stays as the final check.
3. launch.sh: (a) write the build log to a per-run file outside ROOT (for example $EVIDENCE_DIR/build.log, or $VF_BASE/logs/<RUN_ID>-build.log) instead of the shared $VF_BASE/build.log; (b) reword the "state file exists" refusal to say it is this checkout's earlier run and name the file and cleanup.sh; (c) create the state file without clobbering (noclobber or the lock) so two launches from one checkout cannot both proceed; (d) at the end print the state file path and a `VERIFY_FACTORY_STATE=...` line for shells that run scripts from another directory.
4. cleanup.sh: keep the existing check that it only stops the pid named in this run's factoryd.json and only removes its own ROOT and state file. Add a check that ROOT's runs/<id> matches RUN_ID in the state file. Do not remove the shared locks or other runs' state.
5. drive.py: take its default STATE_FILE from the same rule as lib.sh (same key derivation, so the two agree: compute it in Python the same way, or have drive.py call a tiny `lib.sh` function / shared helper script, to avoid two copies drifting). Also update the docstring. drive.py's PID rewrite (line ~151) already uses STATE_FILE, so no other change.
6. doctor.sh and seed-agent-task.sh: confirm they only use VF_STATE_FILE via lib.sh; update help text that names current.env. Add a doctor line that names the state file and run id it is reading, so a reader can see which run was checked.
7. Docs: update SKILL.md (Launch step 1, the "run two verifications side by side" paragraph, the manual CLI line `. /tmp/verify-factory/current.env`, Cleanup, evidence default location) and features/README.md line 7 and any feature file that names current.env. Describe the rule: one state file per checkout, so parallel tasks do not collide; use VERIFY_FACTORY_STATE only to run two scratch instances from one checkout. Give the manual CLI recipe as `. "$(<s>/state-path.sh)"` or similar if a small `state-path.sh` helper is added (prints the state file path for this checkout); add it to the Helpers table.
8. Tests: the skill has no unit tests, so add a shell regression script (for example scripts/test-isolation.sh, listed in Helpers) that uses a temp VERIFY_FACTORY_BASE and checks: two different checkout paths give different state files, the same path gives the same one, an explicit VERIFY_FACTORY_STATE wins, and N parallel vf_pick_port-under-lock calls return distinct ports. Keep it free of agent spend.
Do not touch the user's factoryd on port 4747 or ~/.factory.

### Verification plan

### Approach
The change is to the verify-factory skill scripts, so the running app is a scratch factoryd launched by those scripts. The checks run two real scratch instances at the same time from two different checkouts, using the skill's launch.sh, doctor.sh, drive.py (snap and api) and cleanup.sh. No agent runs are planned, so the live-check spend is $0 (well under the $2 allowance). If there is no second worktree available, make one with `git worktree add` in a temp dir (and remove it afterwards) so no other task's state is touched.

### Acceptance and definition of done
The task has no numbered acceptance criteria or definition of done items; its single requirement is "every verify run uses a unique directory, port and so on, so concurrent runs do not step on each other". I will check that requirement through each item below.

1. Distinct state files. From worktree A and from a second worktree B, run `$S/launch.sh` at the same time (background both, wait for both). Evidence: the two launch transcripts, showing different state file paths, different RUN_ID, ROOT, FACTORY_HOME, PORT and PID, and `ls $VF_BASE/state`.
2. Both daemons stay up and healthy. Run `$S/doctor.sh` from each checkout and capture both all-PASS transcripts. Run `$S/drive.py journey board` (or `snap /`) from each and keep the two screenshots plus an `api /api/projects` response from each, each answering on its own port with its own token.
3. Cleanup of one leaves the other untouched. Run cleanup.sh in A. Expect: A's root, home and state file are gone, A's port is free (`lsof` empty), and B's pid still alive with B's doctor still PASS and B's board still loading. Then clean up B. Evidence: transcripts, lsof output, `ls` of /tmp/verify-factory/runs before and after.
4. Reproduce the original failure on the old scripts first (git stash is not allowed; use `git show HEAD:...` copies or run the scripts from main) to show that a second launch is refused or the shared current.env is overwritten, then show the new behaviour. Evidence: the before transcript.
5. Port race. Run the new isolation test script and a launch of 3 checkouts at once; expect 3 distinct ports in 4800 to 4999, none 4747.
6. Edge cases: (a) relaunching from the same checkout while its run is still recorded is refused with the new message naming the state file; (b) explicit VERIFY_FACTORY_STATE and VERIFY_FACTORY_BASE still override (launch two instances from one checkout with different values and check both work); (c) cleanup run twice is safe and prints "nothing to clean"; (d) a failed launch (for example FACTORY_PORT=4747) still cleans only its own state and leaves a concurrent run alone; (e) running scripts from a subdirectory of the worktree finds the same state file as from the root; (f) drive.py and lib.sh compute the same state path (compare `drive.py` error text with the shell value).
7. Safety: before and after everything, confirm the user's factoryd pid on 4747 is unchanged (`lsof -nP -iTCP:4747 -sTCP:LISTEN -t`); do not print ~/.factory/factoryd.json.
8. Docs: grep the skill folder for `current.env` and for stale claims (SKILL.md, features/*.md, script help text); check that each remaining mention is intentional and that `--help` on launch, doctor and cleanup describes the new default.
9. Static checks: `bash -n` and `shellcheck` (if installed) on every changed script, `python3 -m py_compile` on drive.py, and the new isolation test script passing, with its output captured.

### Nearby features to re-check
The single-instance path still works end to end: launch, doctor, `drive.py journey board` and `journey signin-persistence` (which restarts the scratch factoryd and rewrites the PID in the state file), `seed-agent-task.sh blocked` (free), then cleanup. Also the `--evidence-dir` option and the evidence folder being kept after cleanup. Run `pnpm -r test` only if any workspace package changed (none is expected).

### Evidence
CLI transcripts for each step, the screenshots from both scratch instances, API responses, and the lsof and ls listings, saved under the evidence folder.

<!-- factory:end run 70 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 0f7f2b99-5ab4-4726-9831-9a54987d431b:
Changed: Each checkout (task worktree) of verify-factory now has its own state file, /tmp/verify-factory/state/<checkout dir name>-<cksum of path>.env, instead of the shared current.env. Concurrent verify runs from different worktrees no longer overwrite or clean up each other. Changes, committed on the branch:
- lib.sh: new checkout-key function and per-checkout VF_STATE_FILE; VERIFY_FACTORY_STATE and VERIFY_FACTORY_BASE still override. New constants for the state, lock and log directory names and the lock timeout. New vf_lock_launch / vf_unlock_launch (atomic mkdir lock, bounded wait, released by an EXIT trap). vf_pick_port now skips ports recorded in other state files.
- launch.sh: the lock covers port pick, state-file creation and daemon start. The first state-file write uses noclobber, so a second launch from the same checkout fails. The build log is per run in $VF_BASE/logs/<id>-build.log. The refusal message names the state file and cleanup.sh. The end of the output prints a VERIFY_FACTORY_STATE=... line. Help text updated.
- cleanup.sh: refuses when ROOT is not $VF_BASE/runs/<RUN_ID>. It never touches other runs' state or the lock.
- doctor.sh: prints "reading <state file> (run <id>)".
- drive.py: takes its default state file from the new state-path.sh, so there is one copy of the rule. Docstring updated.
- state-path.sh (new): prints this checkout's state file path.
- test-isolation.sh (new): no-cost regression test.
- SKILL.md, features/README.md and features/task-page.md: no current.env mentions remain; Helpers table and Launch/side-by-side text updated.
Verified: - test-isolation.sh passes all 10 checks: different checkouts get different state files, the same checkout gets the same one, a subdirectory finds the same one, an explicit VERIFY_FACTORY_STATE wins, drive.py and lib.sh agree, 8 parallel lock-guarded picks are distinct and within 4800-4999 and not 4747, and the lock is released afterwards.
- `bash -n` passes on all changed shell scripts and `py_compile` passes on drive.py. shellcheck is not installed on this machine, so shellcheck.log only holds "command not found".
- Single-instance smoke on this worktree (--no-build) worked end to end:
  - launch succeeded on port 4983.
  - A second launch from the same checkout was refused with the new message naming the state file.
  - doctor was all PASS and showed the state file and run id.
  - cleanup run from the packages/ subdirectory found the same run and removed it.
  - A second cleanup printed "nothing to clean".
  - The state and locks directories were empty afterwards.
  - The user's factoryd on 4747 kept pid 25719 throughout.
- No stray background processes were left.
Left: Not done here, left for the verify step per the plan:
- Two real scratch daemons running at once from two worktrees (launch, doctor, drive.py snap and api, cleanup of one leaving the other up).
- The before-the-fix reproduction on the old scripts.
- A 3-way simultaneous launch.
- The explicit-override and FACTORY_PORT=4747 failed-launch edge cases.
- drive.py journeys, including signin-persistence, and seed-agent-task.sh blocked. drive.py's new default state-file lookup was only checked by importing the module, not by running a journey.
- shellcheck, since it is not installed.
Evidence: /Users/josh/.factory/runs/70/evidence/test-isolation.log: output of the isolation regression test, all 10 checks PASS.
/Users/josh/.factory/runs/70/evidence/smoke-single-instance.log: launch, refused second launch, doctor, cleanup from a subdirectory, and repeated cleanup on the new scripts.
/Users/josh/.factory/runs/70/evidence/shellcheck.log: shellcheck is not installed, so it only records "command not found".

Review of run 70 by opus: nothing blocks merging
The change meets the requirement: each checkout gets its own state file, a lock serialises port picking (which also skips ports other runs recorded), each run gets its own build log, and no project rule is broken. Not blocking, but a follow-up is recommended: if a launch dies without releasing the global launch lock, every later launch from every task waits 120 s and fails. A refused launch also leaves empty scratch directories behind, and drive.py keeps an unused VF_BASE constant.

Evidence for run 70: 2 pass, 1 fail
Failing: AC 1
Run page: http://127.0.0.1:4747/p/factory/t/TASK-107?run=70

Fix round 2 (human comment), session 0f7f2b99-5ab4-4726-9831-9a54987d431b:
Changed: I took your suggestion and made the launch lock recover from a dead holder. The lock is now a symlink at $VF_BASE/locks/launch.lock whose target is the holder's pid, so creating it records the owner in one atomic step.
- When `ln -s` fails, vf_lock_launch reads the holder pid. If that pid is dead, vf_break_stale_lock breaks the lock and launch retries immediately.
- The break works by renaming the lock to a name only the breaking process uses, so of several waiters only one removes it. If the renamed lock turns out to name a different pid, it is put back. A short message is printed to stderr when a stale lock is removed.
- A lock held by a live pid is never broken. The wait still ends after 120 s, and the error now names the running holder pid.
- vf_unlock_launch removes the lock only if it still names this process.
- test-isolation.sh has new checks: the lock names its holder, a live holder's lock is respected, a lock left by a SIGKILLed holder is broken and re-taken, and the removal is reported.
- SKILL.md Launch step 4 now says the lock records its holder pid and is broken automatically when that process is dead.
- One risk I kept: pid reuse. If the dead holder's pid number has been reused by an unrelated live process, the lock stays until the 120 s timeout. This is rare and fails safe.
Verified: - test-isolation.sh passes all 16 checks. The 10 from round 1 still pass, and the 6 new lock checks pass: the lock names its holder, a live holder is respected, a SIGKILLed holder leaves the lock behind, the stale lock is recovered, the recovery is reported, and the lock is released afterwards.
- Real smoke test: I planted a lock pointing at dead pid 999999, then ran launch.sh --no-build. It printed the stale-lock removal message and launched. doctor was all PASS, cleanup removed the run, and the locks directory was empty afterwards.
- `bash -n` passes on lib.sh and test-isolation.sh. No background processes were left running.
Left: 
Evidence: /Users/josh/.factory/runs/70/evidence/round-2/test-isolation.log: output of test-isolation.sh, all 16 checks PASS, including the SIGKILL stale-lock recovery.
/Users/josh/.factory/runs/70/evidence/round-2/launch-with-stale-lock.log: launch.sh, doctor.sh and cleanup.sh run after planting a lock for dead pid 999999; shows the stale-lock removal message and an empty locks directory at the end.

Review of run 70 by opus: nothing blocks merging
The diff meets the requirement: each checkout gets its own state file, build log and port, and port picking runs under a launch lock. Since round 1, a later launch removes the lock when the pid that holds it is dead, which fixes round 1's main follow-up. Still open but minor: a refused launch leaves an empty run directory, SKILL.md repeats a phrase, drive.py keeps an unused VF_BASE, and two waiters breaking a stale lock at once have a narrow race.

Evidence for run 70: 8 pass, 1 fail
Failing: AC 1
Run page: http://127.0.0.1:4747/p/factory/t/TASK-107?run=70
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T03:42:02Z

---

executor: factory
run: 70
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:51:29Z

---

executor: factory
run: 70
plan: approved by web

---

author: factory
created: 2026-12-11T03:51:30Z

---

executor: factory 5eb57de-dirty
run: 70
starting: implement

---

author: factory
created: 2026-12-11T03:59:43Z

---

executor: factory
run: 70
blocked: verify
reason: verify.tests is set (pnpm -r test) but the verify report has no testRun

---

author: factory
created: 2026-12-11T04:00:29Z

---

executor: factory
run: 70
resumed by: web
from step: verify

---

author: factory
created: 2026-12-11T04:11:46Z

---

executor: factory
run: 70
sent back by: web
fix round: 2
comment: The global lock has no recovery when its holder dies (medium, should fix soon). vf_lock_launch uses mkdir and releases the lock through an EXIT trap. If launch is killed with SIGKILL, or its process group dies in a way that skips the trap, locks/launch.lock stays behind. Every later launch, from every task, then waits 120 s and fails. The error message says "remove it if no launch is running", but an agent cannot easily tell whether another launch is running. An agent that removes the lock during a real launch brings back the port race. This adds a new resource that every run shares, which works against the task's goal. Suggested fix: write $$ into the lock directory and treat the lock as stale when that pid is dead. Alternatively use flock (not on stock macOS) or a shlock-style pid file.

---

author: factory
created: 2026-12-11T04:20:21Z

---

executor: factory
run: 70
blocked: verify
reason: verify.tests is set (pnpm -r test) but the verify report has no testRun

---

author: factory
created: 2026-12-11T04:47:25Z

---

executor: factory
run: 70
resumed by: web
from step: verify

---

author: factory
created: 2026-12-11T04:55:07Z

---

executor: factory
run: 70
merged: 0f41de701f98551d5e7a92fb4d1bdd3a0188b5e9
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 70 (branch factory/TASK-107-r1) into main as commit 0f41de701f98551d5e7a92fb4d1bdd3a0188b5e9.

Round 1:
Changed: Each checkout (task worktree) of verify-factory now has its own state file, /tmp/verify-factory/state/<checkout dir name>-<cksum of path>.env, instead of the shared current.env. Concurrent verify runs from different worktrees no longer overwrite or clean up each other. Changes, committed on the branch:
- lib.sh: new checkout-key function and per-checkout VF_STATE_FILE; VERIFY_FACTORY_STATE and VERIFY_FACTORY_BASE still override. New constants for the state, lock and log directory names and the lock timeout. New vf_lock_launch / vf_unlock_launch (atomic mkdir lock, bounded wait, released by an EXIT trap). vf_pick_port now skips ports recorded in other state files.
- launch.sh: the lock covers port pick, state-file creation and daemon start. The first state-file write uses noclobber, so a second launch from the same checkout fails. The build log is per run in $VF_BASE/logs/<id>-build.log. The refusal message names the state file and cleanup.sh. The end of the output prints a VERIFY_FACTORY_STATE=... line. Help text updated.
- cleanup.sh: refuses when ROOT is not $VF_BASE/runs/<RUN_ID>. It never touches other runs' state or the lock.
- doctor.sh: prints "reading <state file> (run <id>)".
- drive.py: takes its default state file from the new state-path.sh, so there is one copy of the rule. Docstring updated.
- state-path.sh (new): prints this checkout's state file path.
- test-isolation.sh (new): no-cost regression test.
- SKILL.md, features/README.md and features/task-page.md: no current.env mentions remain; Helpers table and Launch/side-by-side text updated.
Verified: - test-isolation.sh passes all 10 checks: different checkouts get different state files, the same checkout gets the same one, a subdirectory finds the same one, an explicit VERIFY_FACTORY_STATE wins, drive.py and lib.sh agree, 8 parallel lock-guarded picks are distinct and within 4800-4999 and not 4747, and the lock is released afterwards.
- `bash -n` passes on all changed shell scripts and `py_compile` passes on drive.py. shellcheck is not installed on this machine, so shellcheck.log only holds "command not found".
- Single-instance smoke on this worktree (--no-build) worked end to end:
  - launch succeeded on port 4983.
  - A second launch from the same checkout was refused with the new message naming the state file.
  - doctor was all PASS and showed the state file and run id.
  - cleanup run from the packages/ subdirectory found the same run and removed it.
  - A second cleanup printed "nothing to clean".
  - The state and locks directories were empty afterwards.
  - The user's factoryd on 4747 kept pid 25719 throughout.
- No stray background processes were left.
Left: Not done here, left for the verify step per the plan:
- Two real scratch daemons running at once from two worktrees (launch, doctor, drive.py snap and api, cleanup of one leaving the other up).
- The before-the-fix reproduction on the old scripts.
- A 3-way simultaneous launch.
- The explicit-override and FACTORY_PORT=4747 failed-launch edge cases.
- drive.py journeys, including signin-persistence, and seed-agent-task.sh blocked. drive.py's new default state-file lookup was only checked by importing the module, not by running a journey.
- shellcheck, since it is not installed.

Round 2:
Changed: I took your suggestion and made the launch lock recover from a dead holder. The lock is now a symlink at $VF_BASE/locks/launch.lock whose target is the holder's pid, so creating it records the owner in one atomic step.
- When `ln -s` fails, vf_lock_launch reads the holder pid. If that pid is dead, vf_break_stale_lock breaks the lock and launch retries immediately.
- The break works by renaming the lock to a name only the breaking process uses, so of several waiters only one removes it. If the renamed lock turns out to name a different pid, it is put back. A short message is printed to stderr when a stale lock is removed.
- A lock held by a live pid is never broken. The wait still ends after 120 s, and the error now names the running holder pid.
- vf_unlock_launch removes the lock only if it still names this process.
- test-isolation.sh has new checks: the lock names its holder, a live holder's lock is respected, a lock left by a SIGKILLed holder is broken and re-taken, and the removal is reported.
- SKILL.md Launch step 4 now says the lock records its holder pid and is broken automatically when that process is dead.
- One risk I kept: pid reuse. If the dead holder's pid number has been reused by an unrelated live process, the lock stays until the 120 s timeout. This is rare and fails safe.
Verified: - test-isolation.sh passes all 16 checks. The 10 from round 1 still pass, and the 6 new lock checks pass: the lock names its holder, a live holder is respected, a SIGKILLed holder leaves the lock behind, the stale lock is recovered, the recovery is reported, and the lock is released afterwards.
- Real smoke test: I planted a lock pointing at dead pid 999999, then ran launch.sh --no-build. It printed the stale-lock removal message and launched. doctor was all PASS, cleanup removed the run, and the locks directory was empty afterwards.
- `bash -n` passes on lib.sh and test-isolation.sh. No background processes were left running.

Review: nothing blocked merging. The diff meets the requirement: each checkout gets its own state file, build log and port, and port picking runs under a launch lock. Since round 1, a later launch removes the lock when the pid that holds it is dead, which fixes round 1's main follow-up. Still open but minor: a refused launch leaves an empty run directory, SKILL.md repeats a phrase, drive.py keeps an unused VF_BASE, and two waiters breaking a stale lock at once have a narrow race.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-2-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
