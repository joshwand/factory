---
id: TASK-13
title: Fix loop
status: Done
assignee:
  - '@factory'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-04T01:05:48Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-12
  - TASK-62
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Since TASK-12 every run gets a review on a different model with one blocking flag, but nothing acts on the flag: a blocking review goes straight to evidence and the human. The fix loop sends blocking reviews back to the implementer, resuming its session, and re-verifies and re-reviews, with a cap on automatic rounds (design section 6).

Scope decisions (Josh, 2026-12-02):
- Automatic rounds only. Human send-back is TASK-31, but the fix step takes the text it acts on as an input so TASK-31 can feed it a human comment without reworking it.
- The reviewer keeps returning markdown plus one blocking flag (decision 2026-11-28); no structured findings list.
- The fix step resumes the implement session on the implement model. models.fix is removed from config.
- Evidence from every round is kept; the bundle shows the final round.
- Showing rounds on the web run page is left to TASK-29.
- The sync step the design puts before each verify belongs to TASK-30, which depends on this task.

TASK-62 makes steps repeatable within a run (round numbers on steps, round-scoped skip checks, worktree baselines and evidence folders, and an entry point that starts a new round). This task builds the fix loop on it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When the review is blocking and rounds remain, the run enters a new fix run state and step that resumes the latest implement or fix session with the full review markdown, telling the agent to address each blocking finding, commit, and add notes for the round
- [x] #2 The fix step takes the text it acts on and its source (review or human) as inputs, so TASK-31 can start a fix from a send-back comment without changing the step
- [x] #3 After a fix, verify and review run again as a new round through TASK-62's round entry point; the reviewer also gets the previous round's review and says whether each earlier blocking finding was addressed
- [x] #4 Automatic rounds stop at review.maxFixRounds (0 means no fix step), counted from the stored rounds so a restart does not reset the count
- [x] #5 A run that uses up its rounds still proceeds to evidence; the evidence bundle and task notes state that the review still blocks after N rounds and include the final review
- [x] #6 The evidence bundle shows the final round's verify results and links the earlier rounds' evidence subfolders
- [x] #7 An interrupted fix step resumes its session with the interrupted note, within MAX_STEP_ATTEMPTS
- [x] #8 The fix step can ask the operator through ask_operator, and the reply resumes the fix session
- [x] #9 Fix steps run on the implement model and count against perRunUsd and the per-step limits; a budget spent before a fix blocks the run with the reason; models.fix is removed from the config schema, factory.yml examples and the design doc
- [x] #10 The factoryd transition log, factory restart's mid-flight check (RESUMABLE_RUN_STATES) and the web app's run-state labels handle the fix state
- [x] #11 Fake-runner tests cover a clean first review, one fix round then a clean review, exhausted rounds, maxFixRounds 0, and a restart during a fix and during the second round's verify
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 19 verification plan

### Verification plan for TASK-13 (fix loop)

This is the plan saved in `verification-plan.md` before coding. Changes made while working are marked.

#### Acceptance criteria
- AC1 (fix state and step, resumed with the review): a fake-runner test where the first review blocks. It will assert a `fix` step in round 2, a run state `fix`, `resumeSessionId` equal to the implement session, a prompt with the full review markdown and "address each blocking finding", the commit instruction, and a notes entry for the round.
- AC2 (fix input and source): unit tests of `buildFixPrompt` for the `review` and `human` sources, an engine test calling `startRound(runId, "fix", {text, source: "human"})` directly, the stored round-start event carrying text and source, and a refusal when the input is missing.
- AC3 (re-verify and re-review as a new round, previous review given): round 2 has verify, review and evidence steps. The second review prompt contains the first review and the "was each earlier blocking finding addressed" instruction, and the first review prompt does not.
- AC4 (cap from stored rounds): tests for `maxFixRounds` 2 with always-blocking reviews (exactly 2 fix rounds), `maxFixRounds` 0, and a restart showing the count is read from stored events.
- AC5 (exhausted rounds still reach evidence): the run reaches awaiting-human, and `evidence.md` and the task notes say the review still blocks after N rounds and include the final review.
- AC6 (bundle shows the final round and links earlier rounds): the root `evidence.md` shows the final round's results with paths relative to the evidence folder and links `round-N/`. Earlier round files remain, and stored results are the final round's.
- AC7 (interrupted fix): the rerun resumes the fix session id with the interrupted note, and `MAX_STEP_ATTEMPTS` interruptions block the run.
- AC8 (ask_operator in fix): the fix asks, the run goes awaiting-human, `reply` puts the run in state `fix`, and the resumed session gets the reply.
- AC9 (model, budget, config): the fix model equals the implement model. A budget spent before the fix blocks with the reason, and cost and per-step limits are checked. `models.fix` is gone from the schema, `factory.yml` and the design doc, and an old config that still has it loads.
- AC10 (log, restart, web labels): the transition log shows `review>fix`, `RESUMABLE_RUN_STATES` contains `fix` and `listActiveWork` lists a run in state `fix`, and a web-lib check that `fix` is an active state that does not need the human.
- AC11 (fake-runner scenarios): clean first review, one fix round then clean, exhausted rounds, `maxFixRounds` 0, a restart during a fix, and a restart during round 2's verify.

#### Definition of done
- DoD1: review `systemArchitecture.md` and `repoStructure.md` and update them.
- DoD2: update the design doc for the fix step, rounds, the models line and the evidence bundle behaviour.
- DoD3: run the narrow tests while working, then `pnpm -r test` once at the end, and save the summary line.

#### Edge cases
- Review output missing or invalid: no fix starts.
- `maxFixRounds` 0, 1 and larger.
- Human rounds not counted against the automatic cap.
- A restart between a blocking review and the round start repeats the decision without repeating a round.
- A restart after the evidence step was interrupted starts no new fix round.
- A fix with no earlier session to resume blocks with a reason.
- A missing fix summary still writes notes.
- Backlog edits made by a fix are reverted.
- The fix budget already spent blocks the run.

#### Regression checks
- The existing engine, rounds, evidence, restart, reply and web tests run unchanged, except where criterion 6 changes the root `evidence.md` (changed: the rounds test now expects the final round at the root and round 1's file kept as `round-1-evidence.md`; the review-notes test now sets `maxFixRounds: 0`).
- Replies to implement and verify questions still work.
- A config that still has `models.fix` still loads.

#### Evidence to save
- Planned: `core-engine-tests.log`, `config-tests.log`, `daemon-tests.log`, `web-tests.log`, `full-test.log`, `typecheck.log`, `grep-models-fix.log`, `docs-diff.txt`.
- Changed: the core engine, config and store tests are in one file (`core-engine-config-store-tests.log`). Daemon and web results are in `full-test.log`. `docs-diff.txt` was not saved; the doc changes are in the commit.

#### Changes to the plan during the work
- Changed: the plan said the bundle would link `round-N/evidence.md`. Intermediate rounds have no evidence step, so the bundle links `round-N/` unless that folder has an `evidence.md`.
- Changed: I added a clause to the notes standing line so it appears only when the review blocks or fix rounds were used.
- Changed: the "restart between review and round start" test stops the engine inside the review session, instead of the fixture-based approach I first sketched.
- Not done: a web label test. The web app shows run states verbatim, so I added only the `fix` active-state assertion.

<!-- factory:end run 19 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session eaad4cbf-4449-430c-93b8-a12bef71329c:
Changed: Blocking reviews now send the run back to the implementer, which resumes its session in a fix round, and the run re-verifies and re-reviews.
- **New fix state and step:** The run gets a `fix` state and a `fix` step role (`engine/fix.ts`, `RunEngine.fix`). The step resumes the latest implement or fix session, runs on the implement model, and can ask the operator. An interrupted fix resumes with the interrupted note, within `MAX_STEP_ATTEMPTS`. It counts against `perRunUsd` and the per-step limits, so a spent budget blocks the run before the fix.
- **Fix input and source:** `startRound(runId, "fix", {text, source})` takes the text to act on and its source (`review` or `human`). The round-start event stores both, so TASK-31 can send a human comment through the same step. A fix round with no text is refused with a `missing-fix-input` error.
- **Automatic rounds:** After a blocking review, the engine starts a fix round while fewer than `review.maxFixRounds` automatic rounds have been used. The count comes from the stored round-start events (source `review`), so a restart keeps it, and human rounds are not counted. 0 means no fix step.
- **Round 2 and later:** A fix round runs fix, verify, review, then evidence. The reviewer also gets the previous round's review and is told to say whether each earlier blocking finding was addressed. The fix summary goes to the task notes as "Fix round N".
- **Exhausted rounds:** The run still goes to evidence. `evidence.md` has a Review section, and the task notes carry the final review markdown. Both say the review still blocks after N automatic fix rounds, or that fix rounds are turned off when `maxFixRounds` is 0.
- **Bundle:** The root `evidence.md` is now the final round's bundle, with its results and links to the earlier rounds' folders. Each round keeps its own `round-N/evidence.md` and files. A round-1 `evidence.md`, when one exists, is kept as `round-1-evidence.md` and linked.
- **Restart and log:** `RESUMABLE_RUN_STATES` and reply targeting include `fix`. The factoryd transition log needed no code change (it logs `from` and `to` for any state), and a test checks `review>fix`. The web app shows run states verbatim, so it needed no label change. I added an assertion that `fix` counts as active and does not need the human.
- **Config and docs:** `models.fix` is removed from the schema, `factory.yml` and the design doc. A config that still has it loads and the key is dropped. The design doc and both basicTruths files are updated.
- **Existing tests I changed:** The rounds test no longer expects the root `evidence.md` to be round 1's. The review-notes test now sets `maxFixRounds: 0`.
- **Commit:** Everything is committed on the branch in one commit.
Verified: - **Full run:** `pnpm -r test` passes: core 508 passed | 3 skipped (511), daemon 165 passed, web 186 passed. Saved to `full-test.log`.
- **Type check:** `pnpm -r typecheck` is clean for core, daemon and web. Saved to `typecheck.log`.
- **Fake-runner tests, all in `engine.test.ts` under "fix loop":**
  - a clean first review, with no fix step;
  - one fix round then a clean review;
  - three rounds of evidence kept, with the bundle showing the final round and linking the earlier ones;
  - exhausted rounds going on to evidence;
  - `maxFixRounds` 0;
  - a human round not using up automatic rounds;
  - a spent budget blocking before the fix;
  - fix cost and limits;
  - a restart during a fix, which resumes the same session with the interrupted note and starts no extra round;
  - a restart during round 2's verify;
  - a restart between the review and the round start;
  - too many interruptions blocking the run;
  - the fix asking the operator, with the reply resuming the same session.
- **Unit tests:** The fix prompt (review and human sources), the fix notes, the review standing wording, the `fix` constants, `listActiveWork` with a `fix` run, and the old-config-with-`fix` case.
- **Not run:** I did not drive a live factoryd, a real model session or the web app. The fix loop is proven only through the fake runner. I did not use the verify-factory skill.
- **Evidence:** `grep-models-fix.log` shows only explanatory mentions of `models.fix` left, in the design doc and two code comments or test cases.
Left: - **Manual run:** Nothing was run against a real model or a live factoryd, so the first real fix round should be watched.
- **Web run page:** It does not yet show rounds (TASK-29).
- **Sync step:** The sync before each verify is TASK-30.
- **Human send-back:** TASK-31 can call `startRound(runId, "fix", {text, source: "human"})` directly.
- **Decision for you:** I chose to overwrite the root `evidence.md` with the final round's bundle and keep round 1's as `round-1-evidence.md`. The task text did not spell this out, so say if you want a different layout.
Evidence: /Users/josh/.factory/runs/19/evidence/verification-plan.md: the plan saved before any code was written.
/Users/josh/.factory/runs/19/evidence/typecheck.log: `pnpm -r typecheck` for core, daemon and web, clean.
/Users/josh/.factory/runs/19/evidence/core-engine-config-store-tests.log: core engine, config and store tests, 335 passed (includes the fix-loop scenarios).
/Users/josh/.factory/runs/19/evidence/full-test.log: final `pnpm -r test` for all packages: core 508 passed | 3 skipped (511), daemon 165 passed, web 186 passed.
/Users/josh/.factory/runs/19/evidence/grep-models-fix.log: remaining `models.fix` mentions, all explanatory (design doc, one code comment, one test).
Plan file: saved before the first commit

Review of run 19 by opus: nothing blocks merging
From reading the code, all 11 acceptance criteria and 3 definition-of-done items appear met. The fix loop is built on startRound, restarts recompute from stored state, and the tests cover every listed scenario. I did not run the tests, had only Read, Grep and Glob, and could not see the last 19 KB of the diff. The non-blocking issues are a "turned off" evidence line based on the round count instead of the config, a weak budget assertion in test F9, the fix step's undocumented use of the implement MCP policy, and a stale doc comment.

Evidence for run 19: 17 pass, 3 fail
Failing: DoD 1, check 5, check 6
Run page: http://127.0.0.1:4747/p/factory/t/TASK-13?run=19
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-03T23:57:30Z

---

executor: factory 67b6130-dirty
run: 17
starting: worktree

---

author: factory
created: 2026-12-03T23:57:36Z

---

executor: factory
run: 17
blocked: implement
reason: Not logged in · Please run /login

---

author: factory
created: 2026-12-04T00:14:37Z

---

executor: factory
run: 17
aborted by: web
retry: run 2 queued

---

author: factory
created: 2026-12-04T00:14:38Z

---

executor: factory 67b6130-dirty
run: 18
starting: worktree

---

author: factory
created: 2026-12-04T00:14:43Z

---

executor: factory
run: 18
blocked: implement
reason: Not logged in · Please run /login

---

author: factory
created: 2026-12-04T00:26:01Z

---

executor: factory
run: 18
aborted by: web
retry: run 3 queued

---

author: factory
created: 2026-12-04T00:26:01Z

---

executor: factory 0cb1f02-dirty
run: 19
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Blocking reviews now go back to the implementer: a fix step resumes the latest implement or fix session with the review markdown, then verify and review run again as a new round through startRound. Automatic rounds stop at review.maxFixRounds (0 turns them off), counted from stored round-start events so a restart keeps the count; human rounds are not counted. The fix step takes its text and source (review or human) as inputs for TASK-31. Exhausted rounds still go to evidence, and the bundle and notes say the review still blocks after N rounds. The root evidence.md is the final round's bundle and links earlier round folders; round 1's is kept as round-1-evidence.md. models.fix is removed from the schema, factory.yml and the design doc; old configs with it still load. Factory run 19 implemented and verified it; the opus review found nothing blocking. User approved; merged to main as ddf736b (git merge --no-ff factory/TASK-13-r3). pnpm -r test on merged main: core 508 passed and 3 skipped, daemon 165, web 186, exit 0.

Known gaps the user accepted: only fake-runner tests; no live factoryd or real-model fix round has run yet, so the first real one should be watched. The evidence page showed 3 fails (DoD 1, worktree-unchanged check, working-agreements check), all 'reported as pass but cites no valid artifact' (TASK-63). The verifier saw the daemon projects-sync test 're-syncs when config.yml changes' fail intermittently; it passed on the merged-main run. Non-blocking review notes left open: the 'turned off' evidence line keys on the round count instead of the config, a weak budget assertion in test F9, the fix step's undocumented use of the implement MCP policy, and a stale doc comment.
<!-- SECTION:FINAL_SUMMARY:END -->
