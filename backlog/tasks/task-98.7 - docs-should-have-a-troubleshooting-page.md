---
id: TASK-98.7
title: docs should have a troubleshooting page
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:12Z'
updated_date: '2026-12-21T19:08:31Z'
labels: []
dependencies:
  - TASK-98.1
parent_task_id: TASK-98
ordinal: 110000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When factory misbehaves the user has to know where to look. The common cases today: factoryd not running or stale, a project not being watched, a main checkout off main pausing runs and holding backlog writes, a blocked run, a run that failed on a Claude Code login.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/troubleshooting.md says where factoryd's logs, factoryd.json, the store and run evidence live under FACTORY_HOME
- [x] #2 The page gives symptom, cause and fix for each case in the description, each checked against the code that produces the symptom
- [x] #3 The page explains factory stop, restart and start --detach and when to use each
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 98 verification plan

### Implementation plan

Add one new file, `docs/troubleshooting.md`, and one index line in `README.md`. No code changes.

Write every claim from the code named below. Re-read each source before writing the sentence it backs, and quote the log line, CLI message or UI text exactly as the code produces it.

1. Where things live (criterion 1). A short table under `FACTORY_HOME`, which defaults to `~/.factory` (confirm in `packages/core/src/config/home.ts`).
   - `logs/factoryd.log`: line logger in `packages/daemon/src/logger.ts`, format `<iso time> LEVEL message {json}`.
   - `logs/factoryd.out`: stdout and stderr of a detached factoryd, where crashes and warnings land (`detach.ts`).
   - `factoryd.json`: pid, version, startedAt, port and token. Mode 0600 and a secret, so tell the reader never to paste it. It exists only while factoryd runs (`instance.ts`).
   - `state.db` (`STATE_DB_FILENAME` in `factoryd.ts`), with a read-only `sqlite3 -readonly` example on the `runs`, `steps` and `questions` tables.
   - `config.yml`, `session-secret`, `worktrees/<project>/` and `runs/<run-id>/evidence/`. Confirm the evidence path and its round subfolders against `evidenceOutputDir`, and the worktree path against `createRunWorktree`.
2. Stopping and starting (criterion 3). Cover each command with when to use it.
   - `factory stop`: SIGTERM to the pid in `factoryd.json` after checking that the process is a factoryd (`stopInstance`). Give the four outcomes with the exact messages from `cli.ts`: not running, stale, timeout and stopped. The wait is 15 s (`DEFAULT_STOP_TIMEOUT_MS`). Check `shutdown.ts` before saying what happens to running work.
   - `factory start`: foreground, logs also go to stdout, `InstanceAlreadyRunningError` message on a second start.
   - `factory start --detach`: background, returns once the API answers (60 s timeout). On failure it prints the last 20 lines of `factoryd.out` and `factoryd.log`. The README covers `EADDRINUSE` and `webPort`, so link to it.
   - `factory restart`: waits for running steps and runs (default 30 min, `--now` skips the wait, `--wait-timeout`). It stops factoryd and starts a detached one from the build on disk. If the new build fails to start, it starts the backup of the previous build (`build-backup.ts`) and exits non-zero. Say when to use restart (after rebuilding) versus stop (to take it down) versus start --detach (nothing running).
   - Keep `stop`, `restart` and `start --detach` each with a one-line "use when".
3. Symptom, cause and fix for each case (criterion 2). Use the same layout for each: Symptom, Cause, Fix, and a one-line "Checked against" naming the source file.
   - factoryd not running or stale. CLI commands fail to reach it (read `factoryd-client.ts` for the exact message). `factoryd.json` names a dead pid or a reused pid (`isLiveInstance`). `stop` reports "stale". `start` replaces the file and logs `recovered stale factoryd.json` (`factoryd.ts` line 83). The fix is `factory start --detach` or `factory restart`. Also cover "port taken" and the "version is older than the build" case, if the build watcher in `build-watcher.ts` logs something the reader will see.
   - A project not being watched. The board banners come from `packages/web/src/lib/warnings.ts`: `Project disabled: <lastError>`, `Watcher is down: factory is not picking up tasks (<err>)`, `Project is not being watched` and `Watcher status unknown`. Causes: the project is not in `config.yml` (`factory projects list`, `add`), an invalid `factory.yml` or Backlog config (log line `project disabled`, `projects-sync.ts`), or the `backlog --watch` child exited and is retrying with backoff (`project-watcher.ts` `scheduleRestart`, log `project watcher error` in `factoryd.ts`). Read `api-routes.ts` (around line 430) for what yields `not-watched`. The fix is to correct the config and restart.
   - Main checkout off the base branch. The banner text is in `packages/core/src/watcher/evaluate.ts` (warning kind `main-off-base`): no new runs start and backlog writes are held. Also give the merge-time refusal text from `packages/core/src/engine/constants.ts` (around line 666) and the `main-not-on-base` label in `ApproveActions.tsx`. Read `adapter.ts` and `queue.ts` for held writes: when they replay, and whether anything is lost. The fix is `git switch <base>` in the main checkout. Do not claim a held write is replayed unless `engine.ts` or `queue.ts` shows it.
   - A blocked run. The task page shows "Blocked because <reason>" with Abort and Retry (`BlockedActions.tsx`). The reason is the message of a `BlockRun` (`prepare.ts`, `engine.ts`). List the common reasons with their exact texts: budget spent, interrupted N times, setup command failed or timed out, `worktree.copyFiles` entry missing, merge conflict markers remain, backlog folder changed by the agent, dev server failed, no plan. Then the fix. Read `resume.ts` and `BlockedActions.tsx` for `factory resume <task-id>` with `--turns`, `--minutes` and `--budget`. Also give `factory worktrees prune` for old blocked worktrees. Link to the evidence and logs.
   - A run that failed on a Claude Code login. There is no special login detection in the code. The SDK session ends in error, `failureReason` (`engine.ts` line 3233) returns the session's error text, and `BlockRun` blocks the run with it. So the symptom is a blocked run whose reason is the CLI's own message (read `sdk-runner.ts` lines 355-370: result errors, the stderr tail, or "query ended without a result message"). The page must say it varies and must not invent a message. Cause: factoryd's own environment, not the shell, has no valid Claude Code login. Check `runner/env.ts` for which variables are stripped so the CLI uses its login. A step logs `step session did not use the subscription login` (`engine.ts` line 233, `credentialWatcher`) and the task page shows `Not the subscription login (credential source: ...)` (`TaskParts.tsx` line 194) when a session ran on another credential. Fix: log in with the `claude` CLI as the same OS user that runs factoryd, restart factoryd so it has the same environment, then Retry or `factory resume`. Read `build-watcher.ts` and `detach.ts` to confirm the environment is passed through. Only claim that a restart is needed if the code shows factoryd caches the credentials.
4. Add the index line inside the `docs-index` markers of `README.md`, and change the sentence at line 207 ("There are no pages under `docs/` yet") so it stays true. Link the new page from the README's "where state lives" section only if that fits in one line.
5. Memory updates (definition of done items 1 and 2).
   - `_memory/basicTruths/repoStructure.md`: replace the `docs/` does-not-exist sentence in the README bullet with a mention that `docs/troubleshooting.md` exists.
   - `_memory/basicTruths/systemArchitecture.md`: read it, and record "no update needed" in the notes if nothing changes in the architecture.
   - `_memory/knowledgeBase/designs/factory-design.md`: no design change is expected. Grep it for a troubleshooting or docs section and record the result.
6. Run the checks. There is no code change, so `pnpm -r test` is a regression run. Run it once at the end and paste the summary line in the task notes. Also check whether any test reads README or `docs/` (the grep found none).

### Verification plan

The change is a docs page, so most checks read the page against the code. The page's commands and messages are also exercised against a scratch factoryd (skill `verify-factory`, which never touches the user's instance on port 4747). The running-app checks cost nothing: none of them starts an agent run, and the blocked case uses `seed-agent-task.sh blocked`, which is free.

### Scenarios

1. Reader finds the logs, factoryd.json, store and evidence.
   - Open `docs/troubleshooting.md`.
   - Find the "where things live" section.
   - Follow each path in a scratch home and confirm it exists.
2. Reader's factoryd is stopped or stale.
   - Run `factory stop` in a home with no `factoryd.json`.
   - Confirm the page's quoted message matches the output.
   - Write a `factoryd.json` naming a dead pid, run `factory stop`, then `factory start --detach`, and confirm the stale message and the `recovered stale factoryd.json` log line the page describes.
3. Reader's project is not watched or is disabled.
   - Add a project path with no `factory.yml`, restart.
   - Confirm the board banner and the log line `project disabled` match the page.
   - Fix it and confirm the banner clears.
4. Reader's main checkout is off main.
   - Check out another branch in the scratch project.
   - Confirm the board banner text and that the project card shows the warning.
   - Switch back and confirm the warning clears.
   - Empty case: a project already on base shows no warning.
5. Reader's run is blocked.
   - Seed a blocked task (`seed-agent-task.sh blocked`).
   - Open the task page and confirm the "Blocked because" text and the Abort and Retry buttons.
   - Run `factory resume <task>` as the page says.
6. Reader's run failed on a login.
   - No spend. A real login failure cannot be reproduced without logging the account out, so check the page's claims by reading the code path (`failureReason`, `BlockRun`, `sdk-runner.ts`). The same path as the free blocked task shows how a block reason appears.
7. Reader restarts factoryd.
   - Run `factory restart --now`, `stop`, and `start --detach` on the scratch home.
   - Confirm the page's described outputs.
   - Check the case where start --detach is run twice (already running).

### Expected methods

Acceptance criteria (no changes proposed):

1. Criterion 1 (page says where logs, factoryd.json, store and evidence live): observed. Check the listed paths in a scratch home with `ls`, and read the page. Use the `verify-factory` Launch, then `ls` and `cat` the layout. Evidence is a CLI transcript.
2. Criterion 2 (symptom, cause and fix for each case, each checked against code): observed for factoryd stopped or stale, project not watched, main off base and blocked run (scenarios 2 to 5, screenshots through `drive.py snap` plus CLI transcripts). Read for the login case (scenario 6). Evidence is the transcript or screenshot next to the quoted text in the page, plus the "Checked against" file names, which the reviewer checks by reading.
3. Criterion 3 (stop, restart and start --detach explained with when to use each): observed. Run each command on the scratch home and compare to the page. Also read `cli.ts` usage text and `restart.ts`.

Definition of done:

1. Definition of done item 1 (basicTruths reviewed): read. Diff of `repoStructure.md`, and the notes' statement on `systemArchitecture.md`.
2. Definition of done item 2 (design reconciled): read. The notes say whether `factory-design.md` changed, with a reason if not.
3. Definition of done item 3 (tests): test. Run `pnpm -r test` once at the end and quote the summary line. Docs are not covered by any test, so this checks only that nothing else broke.

Edge cases and nearby features to re-check: the README docs index renders and links to the page, and the README sentence about `docs/` stays true. Run Cleanup after each scratch session and confirm port 4747 is untouched.

<!-- factory:end run 98 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session b77aba36-d738-4b65-bea7-713ff9719398:
Changed: Added docs/troubleshooting.md and committed it on the task branch (43f4517). No code changed. The page covers:
- Where things live under FACTORY_HOME: logs, factoryd.log line format, factoryd.out, factoryd.json (marked as a secret), state.db with read-only sqlite3 examples, config.yml, session-secret, worktrees, and evidence with round folders.
- What factory stop, start, start --detach and restart each do and when to use them, with the exact CLI messages, the 15 s stop wait, the 60 s detach wait, restart's --now and --wait-timeout, and the fallback to the previous build.
- Symptom, cause and fix, plus a "Checked against" line naming source files, for five cases: stale or missing factoryd (including a build that is older than the one on disk), an unwatched or disabled project (the four board banners and the log lines), a main checkout off the base branch, a blocked run (a table of block reasons, resume flags, Retry, Abort, worktrees prune) and a Claude Code login failure.

Two things the code showed that the plan did not expect, both written into the page:
- Writes held while the main checkout is off base sit in an in-memory queue. They replay on the next write after the checkout is back on base. They are lost if factoryd restarts first. The page tells the reader to switch back before restarting.
- Blocked runs have three buttons, Abort, Retry and Resume. The plan named only Abort and Retry.

The README now has a docs-index line and a one-line link in "Where things live". _memory/basicTruths/repoStructure.md now mentions the new page. I did not change systemArchitecture.md because the architecture is unchanged, and I did not change factory-design.md because no design changed and it has no troubleshooting section.
Verified: - `pnpm -r test` passed, with 0 failures: web 402 tests, core 1109 passed and 3 skipped, daemon 297 passed. This only shows that nothing else broke, because no test reads the docs.
- I read each claim on the page against the source named in its "Checked against" line, and quoted the messages, log lines and banner texts as the code writes them.
- Four wording problems came out of that check and are fixed: the claim that agent sessions end with factoryd, what Abort does, when held writes replay, and which watcher failures reach the log. I also checked the SQL column names against the migrations.
- Not verified live: I did not run the scratch factoryd scenarios (verify-factory skill) from the plan. The task said to leave live demonstrations to the verify step. So the page's commands and messages have not been exercised against a running factoryd, and the banners have not been seen in the web app.
- The login case is checked by reading the code path only, as the plan said.
- The README sentence about "no pages under docs/ yet" does not exist. The README already said "Later changes add pages under docs/", which is still true, so I left it alone.
Left: - The verify step should run the plan's scratch-factoryd scenarios against the page:
  - stop with no factoryd.json
  - a stale factoryd.json
  - a disabled project
  - a main checkout off base
  - the seeded blocked run, then `factory resume`
  - restart, stop and a second `start --detach`
- It should also confirm the README docs index and its links render.
- One page claim is worth a live look: that editing a project's factory.yml needs `factory restart`, because factoryd reloads the project list only when config.yml changes.
Evidence: /Users/josh/.factory/runs/98/evidence/pnpm-test-all.log: full `pnpm -r test` output with the exit code (0) as its last line, passing in all three packages.

Fix round 2 (merge conflict), session b77aba36-d738-4b65-bea7-713ff9719398:
Changed: Resolved the one conflict, in _memory/basicTruths/repoStructure.md, and committed the merge (974dc94). The `docs/` entry now lists troubleshooting.md, workflow.md and configuration.md. The README index already had all three links, and git merged it cleanly.
Verified: No conflict markers remain in the file. `pnpm -r test` after the merge exited 0.
Left: 
Evidence: /Users/josh/.factory/runs/98/evidence/round-2/pnpm-test-all.log: full `pnpm -r test` run after the merge, with exit code 0 as its last line.
Verdicts:
- s1: addressed, Resolved the conflict in repoStructure.md, keeping both the troubleshooting.md and configuration.md descriptions, and committed the merge.

Review of run 98 by opus: blocks merging
The troubleshooting page is mostly accurate against the code, but its off-base banner and hold quotes leave out `branch "..."`, so criterion 2 fails for that case (red, confirmed in trigger.ts describeBranch). The login case leaves out the worktree.envAllow pass-through (yellow), and one message quote has nested backticks that break the rendering (green).

Fix round 3 (review), session b77aba36-d738-4b65-bea7-713ff9719398:
Changed: Three edits to docs/troubleshooting.md, committed as 13cc398:
- The off-base banner and the task hold now read `Main checkout is on branch "feature-x", not base branch "main"; ...`, and a sentence gives the detached-HEAD wording.
- The login case now says a session also receives the names listed in `worktree.envAllow` in `factory.yml`. It adds that `ANTHROPIC_API_KEY` is dropped even if listed. The Checked-against line names the `extraEnvAllow` argument in the engine's session calls.
- The first "not running" message is now in a double-backtick code span, so the inner `factory start` no longer closes it.
Verified: I read `describeBranch` in trigger.ts and the `extraEnvAllow` call sites in engine.ts before editing. `pnpm -r test` exited 0 after the change. I did not render the page to check the code span.
Left: 
Evidence: /Users/josh/.factory/runs/98/evidence/round-3/pnpm-test-all.log: full `pnpm -r test` run after the edits, with exit code 0 as its last line.
Verdicts:
- s41: addressed, Banner and hold quotes now use the `branch "feature-x"` wording, with a note on the detached-HEAD form.
- s42: addressed, Added worktree.envAllow and the ANTHROPIC_API_KEY drop to the login case, and the engine call sites to the Checked-against line.
- s43: addressed, Used a double-backtick code span for the message with nested backticks.

Review of run 98 by opus: nothing blocks merging
The round-2 fixes are in: the off-base banner wording, worktree.envAllow in the login case, and the nested-backtick code span. One yellow gap is left: the page suggests resume with --turns and --minutes for setup failures, which factory refuses on prepare-step blocks. A green inaccuracy is also left: the stale-recovery log line includes the old token, not only the old pid.

Evidence for run 98: 8 pass, 1 fail
Failing: DoD 2
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.7?run=98

Fix round 4 (human comment), session b77aba36-d738-4b65-bea7-713ff9719398:
Changed: The branch had gone stale again, so I merged feature/TASK-98 into it and resolved two conflicts:
- **README.md:** the docs index now lists all four pages: configuration, workflow, the new cli.md, and troubleshooting.
- **_memory/basicTruths/repoStructure.md:** the `docs/` entry now describes workflow.md, configuration.md, cli.md and troubleshooting.md. My first merge commit (6725c54) dropped the troubleshooting.md description, so I added it back in d437697.
Verified: No conflict markers remain in either file. I read the README index and the `docs/` entry in repoStructure.md after the fix. `pnpm -r test` exited 0 after the merge.
Left: 
Evidence: /Users/josh/.factory/runs/98/evidence/round-4/pnpm-test-all.log: full `pnpm -r test` run after the merge, with exit code 0 as its last line.

Review of run 98 by opus: nothing blocks merging
I checked the troubleshooting page's quoted messages, timings and env-allowlist claims against the source, and they match. Verify's live evidence covers the observable cases. The only finding is a minor wording issue: the page uses "land", which the user's writing rules ban.

Evidence for run 98: 9 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.7?run=98

Fix round 5 (human comment), session b77aba36-d738-4b65-bea7-713ff9719398:
Changed: The base branch moved again, so I merged feature/TASK-98 into the task branch and resolved two conflicts. The merge commit is 6ae17a0.
- **README.md:** the docs index now lists the new screenshots page and the troubleshooting page.
- **_memory/basicTruths/repoStructure.md:** I kept the other branch's reworked `docs/` entry, which now covers screenshots.md and docs/images/. I added the troubleshooting.md description to it.
Verified: No conflict markers remain in either file. The troubleshooting page is still named in both files, and the merge commit is made. `pnpm -r test` exited 0 after the merge.
Left: 
Evidence: /Users/josh/.factory/runs/98/evidence/round-5/pnpm-test-all.log: full `pnpm -r test` run after the merge, with exit code 0 as its last line.

Review of run 98 by opus: nothing blocks merging
The troubleshooting page meets all three acceptance criteria and matches the code on almost every point. One yellow fix: the page says the 'Project is not being watched' banner is momentary, but a disabled project shows it for as long as it stays disabled. Two green fixes: the stale-recovery log line contains the old token, and `resume --turns` is refused on a blocked prepare step; the page mentions neither.

Evidence for run 98: 9 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.7?run=98
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-15T20:45:14Z

---

executor: factory
run: 98
plan: waiting for approval

---

author: factory
created: 2026-12-21T06:54:03Z

---

executor: factory
run: 98
plan: approved by web

---

author: factory
created: 2026-12-21T06:54:05Z

---

executor: factory 810c667-dirty
run: 98
starting: implement

---

author: factory
created: 2026-12-21T08:03:29Z

---

executor: factory
run: 98
merge refused: conflict
detail: merge conflict in: README.md, _memory/basicTruths/repoStructure.md
files:
- README.md
- _memory/basicTruths/repoStructure.md

---

author: factory
created: 2026-12-21T08:03:39Z

---

executor: factory
run: 98
sent back by: web
fix round: 4
comment: resolve merge conflicts

---

author: factory
created: 2026-12-21T08:21:11Z

---

executor: factory
run: 98
merge refused: conflict
detail: merge conflict in: README.md, _memory/basicTruths/repoStructure.md
files:
- README.md
- _memory/basicTruths/repoStructure.md

---

author: factory
created: 2026-12-21T08:22:06Z

---

executor: factory
run: 98
sent back by: web
fix round: 5
comment: fix merge conflicts

---

author: factory
created: 2026-12-21T19:08:30Z

---

executor: factory
run: 98
merged: bc1a5fbfa7a74f48315215c77b707b462bdf6d58
branch: feature/TASK-98
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 98 (branch factory/TASK-98.7-r1) into feature/TASK-98 as commit bc1a5fbfa7a74f48315215c77b707b462bdf6d58.

Round 1:
Changed: Added docs/troubleshooting.md and committed it on the task branch (43f4517). No code changed. The page covers:
- Where things live under FACTORY_HOME: logs, factoryd.log line format, factoryd.out, factoryd.json (marked as a secret), state.db with read-only sqlite3 examples, config.yml, session-secret, worktrees, and evidence with round folders.
- What factory stop, start, start --detach and restart each do and when to use them, with the exact CLI messages, the 15 s stop wait, the 60 s detach wait, restart's --now and --wait-timeout, and the fallback to the previous build.
- Symptom, cause and fix, plus a "Checked against" line naming source files, for five cases: stale or missing factoryd (including a build that is older than the one on disk), an unwatched or disabled project (the four board banners and the log lines), a main checkout off the base branch, a blocked run (a table of block reasons, resume flags, Retry, Abort, worktrees prune) and a Claude Code login failure.

Two things the code showed that the plan did not expect, both written into the page:
- Writes held while the main checkout is off base sit in an in-memory queue. They replay on the next write after the checkout is back on base. They are lost if factoryd restarts first. The page tells the reader to switch back before restarting.
- Blocked runs have three buttons, Abort, Retry and Resume. The plan named only Abort and Retry.

The README now has a docs-index line and a one-line link in "Where things live". _memory/basicTruths/repoStructure.md now mentions the new page. I did not change systemArchitecture.md because the architecture is unchanged, and I did not change factory-design.md because no design changed and it has no troubleshooting section.
Verified: - `pnpm -r test` passed, with 0 failures: web 402 tests, core 1109 passed and 3 skipped, daemon 297 passed. This only shows that nothing else broke, because no test reads the docs.
- I read each claim on the page against the source named in its "Checked against" line, and quoted the messages, log lines and banner texts as the code writes them.
- Four wording problems came out of that check and are fixed: the claim that agent sessions end with factoryd, what Abort does, when held writes replay, and which watcher failures reach the log. I also checked the SQL column names against the migrations.
- Not verified live: I did not run the scratch factoryd scenarios (verify-factory skill) from the plan. The task said to leave live demonstrations to the verify step. So the page's commands and messages have not been exercised against a running factoryd, and the banners have not been seen in the web app.
- The login case is checked by reading the code path only, as the plan said.
- The README sentence about "no pages under docs/ yet" does not exist. The README already said "Later changes add pages under docs/", which is still true, so I left it alone.
Left: - The verify step should run the plan's scratch-factoryd scenarios against the page:
  - stop with no factoryd.json
  - a stale factoryd.json
  - a disabled project
  - a main checkout off base
  - the seeded blocked run, then `factory resume`
  - restart, stop and a second `start --detach`
- It should also confirm the README docs index and its links render.
- One page claim is worth a live look: that editing a project's factory.yml needs `factory restart`, because factoryd reloads the project list only when config.yml changes.

Round 2:
Changed: Resolved the one conflict, in _memory/basicTruths/repoStructure.md, and committed the merge (974dc94). The `docs/` entry now lists troubleshooting.md, workflow.md and configuration.md. The README index already had all three links, and git merged it cleanly.
Verified: No conflict markers remain in the file. `pnpm -r test` after the merge exited 0.

Round 3:
Changed: Three edits to docs/troubleshooting.md, committed as 13cc398:
- The off-base banner and the task hold now read `Main checkout is on branch "feature-x", not base branch "main"; ...`, and a sentence gives the detached-HEAD wording.
- The login case now says a session also receives the names listed in `worktree.envAllow` in `factory.yml`. It adds that `ANTHROPIC_API_KEY` is dropped even if listed. The Checked-against line names the `extraEnvAllow` argument in the engine's session calls.
- The first "not running" message is now in a double-backtick code span, so the inner `factory start` no longer closes it.
Verified: I read `describeBranch` in trigger.ts and the `extraEnvAllow` call sites in engine.ts before editing. `pnpm -r test` exited 0 after the change. I did not render the page to check the code span.

Round 4:
Changed: The branch had gone stale again, so I merged feature/TASK-98 into it and resolved two conflicts:
- **README.md:** the docs index now lists all four pages: configuration, workflow, the new cli.md, and troubleshooting.
- **_memory/basicTruths/repoStructure.md:** the `docs/` entry now describes workflow.md, configuration.md, cli.md and troubleshooting.md. My first merge commit (6725c54) dropped the troubleshooting.md description, so I added it back in d437697.
Verified: No conflict markers remain in either file. I read the README index and the `docs/` entry in repoStructure.md after the fix. `pnpm -r test` exited 0 after the merge.

Round 5:
Changed: The base branch moved again, so I merged feature/TASK-98 into the task branch and resolved two conflicts. The merge commit is 6ae17a0.
- **README.md:** the docs index now lists the new screenshots page and the troubleshooting page.
- **_memory/basicTruths/repoStructure.md:** I kept the other branch's reworked `docs/` entry, which now covers screenshots.md and docs/images/. I added the troubleshooting.md description to it.
Verified: No conflict markers remain in either file. The troubleshooting page is still named in both files, and the merge commit is made. `pnpm -r test` exited 0 after the merge.

Review: nothing blocked merging. The troubleshooting page meets all three acceptance criteria and matches the code on almost every point. One yellow fix: the page says the 'Project is not being watched' banner is momentary, but a disabled project shows it for as long as it stays disabled. Two green fixes: the stale-recovery log line contains the old token, and `resume --turns` is refused on a blocked prepare step; the page mentions neither.
<!-- SECTION:FINAL_SUMMARY:END -->
