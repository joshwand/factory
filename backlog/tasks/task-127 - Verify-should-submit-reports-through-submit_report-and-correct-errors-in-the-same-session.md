---
id: TASK-127
title: >-
  Verify should submit reports through submit_report and correct errors in the
  same session
status: Done
assignee:
  - '@factory'
created_date: '2026-12-19T06:35:57Z'
updated_date: '2026-12-20T05:33:01Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-126
references:
  - packages/core/src/engine/engine.ts
  - packages/core/src/engine/verify-report.ts
  - packages/core/src/engine/prompt.ts
  - packages/core/src/runner/sdk-runner.ts
  - packages/core/src/runner/structured-output.ts
ordinal: 136000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Runs 92 and 96 blocked after Verify finished because a qualified pass lacked a qualifier and walkthrough steps violated the frame rule. TASK-125 exposes these rules to the SDK, but schema alone cannot check files or transcript contents. Give Verify immediate feedback while it still has its context and evidence. Scope is Verify only. TASK-126 owns the test command and its result. Preserve existing evidence downgrades and any per-statement handling from TASK-122.13. A truthful report of failure is a successful submission.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Verify has a submit_report tool and instructions to use it. An accepted tool payload is the authoritative report without a second model transcription. Free text, fenced JSON or SDK early output cannot bypass acceptance. Plan and Review retain their current contracts.
- [x] #2 Submission and final engine checks share side-effect-free validation of the active report schema and applicable evidence and transcript rules. Recheck before committing. Preserve nonblocking treatment of missing observations, dropped frames and individual rejected statements where applicable.
- [x] #3 Correctable submissions return accepted=false and all identifiable errors with field paths, reasons and actionable guidance. Cover malformed steps, missing qualifiers and failure names absent from the saved transcript. Never suggest changing a verdict to get accepted.
- [x] #4 Verify can correct and resubmit in the same session, round and evidence directory, retaining valid evidence and gathering additional evidence under existing guards. Factory-owned test results remain immutable and the configured command is not rerun.
- [x] #5 Allow three submissions total per Verify step including the initial one. Persist the count across interruptions and resumes of that step. A third rejection or session end without acceptance blocks with actionable diagnostics. Existing budgets, aborts and worktree safeguards take precedence.
- [x] #6 Only one submission can be accepted. Duplicate or concurrent calls, late SDK results and restart cannot publish twice. Rejected submissions create no final report, statements, task notes, base comparisons or fix rounds.
- [x] #7 Valid red results proceed through normal review, base comparison and fix handling as applicable. Safety violations and exhausted limits stop processing without a correction attempt.
- [x] #8 Record attempt number, outcome and concise validation reasons in run diagnostics so operators can distinguish first-pass success, recovery and exhaustion without logging full rejected reports.
- [x] #9 Automated runner and engine tests demonstrate invalid then valid in one session, third rejection, interruption and resume, no submission, duplicate or early output, valid failing evidence and safety or budget stops. Assert exactly-once downstream effects and no test rerun.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 101 verification plan

### Implementation plan

## Decisions made in this plan (record them in factory-design.md)

- Verify's report comes only from the `submit_report` tool. Verify's session stops using `outputFormat`/`StructuredOutput`, so the SDK's early output, the final `structured_output` and the fenced-JSON fallback have no path to a report. Plan, review, implement, fix and base-tests keep today's contract.
- The submission counter and the accepted report live in the store, not in memory, so a restart cannot reset the count or publish twice.
- A rejected submission writes only a diagnostic event and a log line. Only acceptance writes the report.
- The counting window is the round's verify steps after the last resume (`attemptBoundary`), so an operator resume after exhaustion gets three fresh submissions, like the existing `MAX_STEP_ATTEMPTS` reset.
- A report with `driveGuidance.found: false` or failing tests is a truthful report: it is accepted, then the engine blocks or starts a fix round as it does today.
- TASK-122.13 (per-statement handling) is not in this tree (no "statement" code under `packages/core/src/engine` except one prompt line). The shared validator must not turn non-blocking outcomes into rejections: missing observations (`notObserved` steps), dropped frames and downgraded evidence stay in `evidence.ts` (`buildEvidenceResults`, `checkWalkthrough`) and are not rejection reasons. Leave a hook so rejected statements stay non-blocking if that task has merged by implement time.

## Steps (small, each testable on its own)

1. **Spike (no production code yet).** Check how the SDK's in-process MCP server treats a tool call whose arguments fail the tool's zod shape: does it reject before the handler runs, and with what text? Read `createSdkMcpServer` in the installed `@anthropic-ai/claude-agent-sdk` 0.3.332 and write a throwaway test. Outcome decides the tool's advertised input shape. Preferred: advertise the report's top-level fields so the model sees the JSON Schema, but accept `z.any()`-typed fields (or a loose object) so every malformed call reaches our handler, gets counted and gets field-path errors. If the SDK validates first and cannot be loosened, advertise the loose shape and put the schema text in the tool description. Do not rely on SDK-level argument errors for AC 3, because they carry no field paths from us and would not count as submissions.

2. **Shared validator** `packages/core/src/engine/verify-submission.ts` (new), side-effect-free (reads files, writes nothing):
   - `validateVerifySubmission(candidate, {factoryRun, command, evidenceRoot})` returns `{ok:true, report}` or `{ok:false, errors:[{path, reason, guidance}]}`.
   - Schema part: `verifyReportSchema.safeParse`. Flatten Zod issues, including the nested `errors` of `invalid_union` issues (the walkthrough step frame rule and the qualified-pass qualifier rule, both unions). Map each to a dotted path such as `walkthrough[2].steps[1]`, a short reason and guidance (for the step rule: "give `frame` with an evidence path, or `notObserved` saying what the frame needed to show; do not give both"). Collect all issues, not the first.
   - Transcript rules moved out of `recordVerifyOutcome`: exit code nonzero and `testRun.failures` empty (`testFailuresNotListed`); a listed failure absent from the saved, ANSI-stripped log (`failuresMissingFrom`), naming each missing test with guidance to copy names from `test-run.log`; unreadable, empty or `NOT_A_TRANSCRIPT` transcript, or a log whose sha256 differs from `factoryRun.logSha256`. Immutable factory-owned inputs (log, command, exit code) are never advice targets: guidance only says to correct the agent's own `failures`/`excerpt`. When the log itself is bad, mark the error `correctable:false` (it ends the step through the existing block, no retry).
   - Never suggest changing a verdict, status or exit code to get accepted. Add a test that scans all guidance strings for such advice.
   - `recordVerifyOutcome` calls the same function for its final recheck, so the two cannot drift. Keep its existing block messages (`VERIFY_BLOCK.*`) for the final path.

3. **Persistence.** Add `ENGINE_EVENT.verifySubmission` (payload: runId, round, stepId, attempt, outcome `accepted|rejected|exhausted|refused-safety|duplicate`, `reasons` as at most N short `path: reason` strings, no report body). Add the accepted report to the verify step row with `store.saveStepOutput` inside the same `store.transaction` as the `accepted` event, after re-checking in that transaction that no accepted event exists for the round. Add constants `MAX_VERIFY_SUBMISSIONS = 3`, `MAX_LOGGED_SUBMISSION_REASONS`, and `ENGINE_LOG.verifySubmission` in `constants.ts`. Count = submission events of the round with `stepId > attemptBoundary(runId, verify, round)`.

4. **Tool** in `operator-question.ts`: `createQuestionCollector` gets an optional `submitReport` option (handler injected by the engine) and registers `submit_report` next to `ask_operator` and `save_check` on the same always-loaded server. Constants for name and description in `constants.ts`. Result text is JSON-ish and fixed: `accepted: true` plus "end your turn", or `accepted: false`, `attempt N of 3`, `remaining`, and the error list (path, reason, guidance). Calls are serialized through a per-step promise chain so concurrent calls cannot both pass the count or acceptance check. Calls after acceptance return `accepted:false, reason: already accepted` without writing. Calls after exhaustion return the exhausted message without writing.

5. **Engine handler** (`engine.ts`, in `verify()`): build the handler with the step, `factoryRun`, command and evidence root. Order of checks per call: abort signal fired or stop requested (refuse, no count); worktree changed versus the round baseline, read-only (refuse as `refused-safety`, no correction attempt, engine blocks after the session as today); attempt count at 3 (refuse as exhausted); validate; on failure append event, log, return errors (the third rejection also marks the step exhausted); on success commit the transaction from step 3. `runAgentStep` passes the collector's accepted/exhausted state back. Verify's `runAgentStep` call drops `outputSchema`.

6. **After the session** (`verify()`): worktree check and run-budget/abort/limit handling run first and win (a limit, abort or worktree change blocks exactly as today and discards an unpublished report; the accepted marker is reused on a restart only when the step ended `interrupted`, not `failed`). Then: no accepted report and the agent did not ask a question block with `VERIFY_BLOCK.submissionsExhausted`/`noSubmission`, listing the last rejection's paths and guidance and the attempt count; asked sessions end as asked exactly as now. With an accepted report, `recordVerifyOutcome` rechecks it with the shared validator and then does what it does today (store `testRun`, drive guidance block, failure listing, base comparison, which runs only after acceptance). On a restart where the verify step is `interrupted` and an accepted marker exists, skip the session and go straight to the recheck and commit (do not start a new session, do not rerun the test command; `factoryTestRun` already reuses a done result).

7. **Runner** (`runner/types.ts`, `sdk-runner.ts`): add an optional `SessionRunInput.isSubmissionAccepted?: () => boolean`. The runner checks it on each message after the rename result; once true it starts the same grace timer as for valid structured output, then ends the session with `factory_ended_after_output` as a success with no `output`, and the engine appends the existing session-end note. A wall-clock limit after acceptance ends the session the same way. Without the callback nothing changes. The runner never produces a report from this path.

8. **Prompt** (`prompt.ts`, `constants.ts`): replace the verify report instruction with: submit through `submit_report`, read the returned errors, fix only the report (or gather more evidence under the existing guards, the same evidence folder, `save_check` with `refuseExisting`), resubmit; three submissions in all; the factory test log and result cannot be changed and the command is not rerun; a report of a failing check or a failed verdict is a valid submission; never change a result to get accepted; end the turn after `accepted: true`. Update the prompt text for resumed sessions (`INTERRUPTED_NOTE` path) to mention the attempts already used.

9. **Diagnostics** (AC 8): one log line per submission through `options.logger` with run id, step id, attempt, outcome and the short reasons; the blocked-run reason for exhaustion carries the same summary. Distinguish first-pass success (attempt 1 accepted), recovery (accepted after a rejection) and exhaustion in the event payload and log text.

10. **Docs.** Update `_memory/basicTruths/systemArchitecture.md` (Session runner paragraph: verify has no `outputFormat`; new "Verify submission" paragraph: tool, count, events, acceptance rules, runner callback; the verify-report and fix-loop sentences that say a bad report blocks) and check `repoStructure.md` for the new file and add it. Update `_memory/knowledgeBase/designs/factory-design.md` (the verify report in section 8 and the session section near line 628): record the decisions above and the rejected alternatives (keep `StructuredOutput` and add a second tool; count in memory; give a fresh session per attempt; reject unlisted failure names without a count).

## Tests (written alongside each step; see the verification plan)

- `verify-submission.test.ts`: schema errors with paths for malformed steps (both `frame` and `notObserved`, neither, missing `caption`), a qualified pass with no or blank qualifier, many errors at once, failure names absent from a saved transcript with ANSI codes, nonzero exit with no listed failures, tampered log hash, a valid failing-test report, and guidance never recommending a verdict change.
- `engine.test.ts` (FakeRunner invokes the registered `submit_report` handler through the collector, as the existing `askOperator` helper does): invalid then valid in one session, round and evidence dir; third rejection blocks with diagnostics and no report, notes, base comparison or fix round; session ends with no submission; interrupt after a rejection then resume (count persists, 4th is refused); interrupt after acceptance then restart (no second publish, no new session); duplicate and concurrent calls; late call after acceptance; fenced JSON in the final text and `structured_output` ignored; valid failing-test report goes through review, base comparison and a verify fix round exactly once; worktree change, abort and exhausted run budget stop without a correction attempt; the test command's run count stays 1 throughout.
- `sdk-runner.test.ts`: `isSubmissionAccepted` ends the session after the grace period as a success without output; no callback leaves behavior unchanged; verify's call passes no `outputFormat`.
- `prompt.test.ts`: the verify prompt names `submit_report`, the three-submission limit and the immutable test log, and drops the structured-output wording.

### Verification plan

## Verification plan

Read `.claude/skills/verify-factory/SKILL.md` (scratch factoryd, Playwright driver, `seed-agent-task.sh`), CLAUDE.md and the memory docs. Automated tests carry most criteria, because a first-try invalid report cannot be forced from a real model. One live run proves the new tool path end to end in the real daemon.

### Scenarios

1. **First-pass success.** Verify submits a valid report and ends.
   1. The verify session calls `submit_report` with a valid report.
   2. The tool answers `accepted: true`.
   3. The session ends; factory rechecks, stores the report once and the run proceeds to review and evidence.
2. **Invalid then valid in one session.** Verify fixes its report after feedback.
   1. First call has a qualified pass with no qualifier and a step with both `frame` and `notObserved`.
   2. The tool answers `accepted: false` with both errors, their paths and guidance.
   3. Second call is valid and is accepted in the same session, round and evidence folder; no new step row, no second session.
3. **Failure name missing from the transcript.** Test run exited nonzero.
   1. Verify lists a failing test that the saved log does not contain.
   2. Tool rejects naming the test and pointing at `test-run.log`.
   3. Verify corrects the names and is accepted; the base comparison runs once, after acceptance.
4. **Exhaustion.** Three rejections.
   1. Three invalid submissions in a row.
   2. Third answer says no submissions remain.
   3. The run blocks with the attempt count and the last paths and guidance; no report, notes, comparison or fix round exist.
5. **No submission.** Session ends without calling the tool, with free text, fenced JSON or a `structured_output` value. Run blocks with a clear reason; nothing is published.
6. **Interruption and resume.** Restart after one rejection: the next session continues counting (2 left). Restart after acceptance: no second session, no second publish.
7. **Duplicate, concurrent and late calls.** Two simultaneous valid calls publish once; a call after acceptance is refused and writes nothing; a late SDK result is ignored.
8. **Valid red result.** Verify truthfully reports a failing test: accepted, then review, base comparison and a verify fix round happen once each as applicable.
9. **Safety and limits.** Worktree changed by the agent, abort signal, or spent run budget: the call is refused without consuming a correction, and the run blocks as it does today.
10. **Operator question.** Verify asks the operator mid-session: the step ends as asked; after the reply the count so far persists.

### Expected methods

Numbering is the task's current criteria (no criteria changes proposed).

- AC 1 (submit_report tool and instructions, authoritative payload, no bypass, other roles unchanged): test (engine tests for no-submission, fenced JSON, `structured_output`, SDK early output; `prompt.test.ts`; plan, review and base-tests tests unchanged and passing); observed in the live run below that the tool appears and is used.
- AC 2 (shared side-effect-free validation, recheck before commit, nonblocking cases): test (`verify-submission.test.ts` with a file-system spy asserting no writes; engine test that the same function runs at submission and at commit; tests that a `notObserved` step, a dropped frame and a downgraded artifact do not reject); read (diff shows `recordVerifyOutcome` calling the shared function).
- AC 3 (accepted=false with all errors, paths, guidance, no verdict advice): test.
- AC 4 (correct and resubmit in the same session, evidence retained, new evidence under guards, test results immutable, no rerun): test (same step id, session count 1, evidence folder files from before still present, `save_check` still refuses an existing name, `test-run.log` hash unchanged, test-command spawn count 1).
- AC 5 (three submissions, persisted, block on third rejection or session end, precedence of limits and safeguards): test (engine tests for scenarios 4, 5, 6, 9; resume resets via `attemptBoundary`).
- AC 6 (exactly once; rejected creates nothing): test (concurrent and duplicate calls, late result, restart; row counts of step output, notes, base-tests steps and fix rounds after each).
- AC 7 (red results proceed; safety and limits stop without correction attempt): test (scenarios 8 and 9).
- AC 8 (diagnostics with attempt, outcome, concise reasons, no full report): test (events and logger calls asserted for first-pass, recovery, exhaustion; assert the payload contains no report body); observed in the live run (log line).
- AC 9 (automated runner and engine tests listed): test (the list under Tests in the implementation plan, plus `sdk-runner.test.ts`).
- DoD 1 (basicTruths review): read (diff of `systemArchitecture.md` and `repoStructure.md`, or a stated reason for no change in repoStructure).
- DoD 2 (design reconciliation): read (diff of `factory-design.md` with decisions and rejected alternatives; the task note says it was updated).
- DoD 3 (tests pass, summary line in notes): test (`pnpm -r test` once at the end; the narrow runs are `pnpm --filter @factory/core exec vitest run verify-submission engine sdk-runner prompt`).

### Live check (observed)

Use the `verify-factory` skill: `launch.sh`, then `seed-agent-task.sh plain`, approve the plan with `factory approve <run-id>`, and let the run reach awaiting-human. Expect: the verify step used `submit_report` (a `run.verifySubmission` event with attempt 1, outcome accepted, visible in `sqlite3 -readonly <home>/state.db "select kind,payload from events"` and in `<home>/logs/factoryd.log`), exactly one stored verify output, the evidence page rendered through `drive.py snap /p/vf-demo/t/<TASK> ...` with the task page screenshot and ARIA snapshot, then `cleanup.sh`. Expected cost: about $0.25 to $0.50 for the one agent run (scratch cap `perRunUsd` 0.5), inside the $2 allowance. This run cannot force a rejection; rejection and exhaustion are covered by the automated tests, and I say so in the report instead of claiming them observed.

### Regression re-checks

- Verify with `verify.tests` set: factory's test run, log immutability check, base comparison and the verify fix round (TASK-126, TASK-85).
- Verify asking the operator and resuming after a reply.
- Interrupted verify step resume and operator `resumeRun` (attempt reset).
- Evidence step results and downgrades for a stored report (`evidence.test.ts`, `evidence-page*.test.ts` unchanged).
- Wall-clock after output: the session-end note and `factory_ended_after_output` handling (`sdk-runner.test.ts`).
- Plan, review and implement structured-output paths unchanged (`structured-output` tests).
- Final: `pnpm -r build` and `pnpm -r test` once; paste the summary line.

<!-- factory:end run 101 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 7d2037da-f921-44cb-96fd-00f9e5dbc50a:
Changed: Verify's report now comes only from a new `submit_report` tool. Plan, review, implement, fix and base-tests are unchanged.

- **Validator.** `engine/verify-submission.ts` (new) validates a report without writing anything.
  - It checks the report schema, with Zod issues flattened to paths such as `walkthrough[2].steps[1]`. This covers the frame/notObserved rule and the qualified-pass qualifier.
  - It checks the saved test log: readable, non-empty, not a reserved file, unchanged hash, and each listed failure present in the ANSI-stripped log.
  - Guidance never suggests changing a verdict, status or exit code.
  - A log problem is marked not correctable.
  - `recordVerifyOutcome` runs the same function again before it publishes.
- **Tool.** `submit_report` sits on the `factory` MCP server next to `ask_operator` and `save_check`.
  - The SDK checks tool arguments before our handler runs and answers a bad call with an uncounted error that has no field paths. So the tool advertises the report's top-level fields with their JSON Schema but accepts any value for each. Every call therefore reaches our validation.
  - Calls run one at a time.
  - Answers are JSON: `accepted`, `attempt` ("2 of 3"), `remaining`, `message` and the error list with path, reason and guidance.
  - Verify's session no longer sets `outputSchema`, so final structured output, fenced JSON and the SDK's early output cannot produce a report.
- **Counting.** There are 3 submissions per verify step, stored as `run.verifySubmission` events.
  - The count survives interruptions, restarts and operator questions. An operator resume starts a fresh count (via `attemptBoundary`).
  - Events carry attempt, outcome, short reasons and guidance, and never the report. Each call also writes one log line.
  - Only an acceptance writes the report, in one transaction with its event. Duplicate, late and concurrent calls are refused without a write.
  - A worktree change writes a refused-safety event and uses no submission. A stopping engine or abort refuses the call with only a log line.
- **After the session.**
  - A worktree change, limit or abort blocks first and discards an unpublished report.
  - Otherwise the accepted report is rechecked and published, with the base comparison and fix round as before.
  - With no accepted report the run blocks with the attempt count and the last rejection's paths and guidance.
  - A restart after an acceptance publishes the stored report without a new session or a test rerun.
- **Runner.** A new optional `SessionRunInput.isSubmissionAccepted` starts the same grace period. The session then ends as a success with no output (`factory_ended_after_output`), including when the wall clock fires after acceptance.
- **Prompt.** The verify prompt tells the agent to use `submit_report`, that it has 3 submissions, that the test log and result are immutable, and to report truthfully. A resumed session is told how many submissions are used.
- **Docs.** `systemArchitecture.md` has a new "Verify submission" paragraph. `repoStructure.md` lists the new file. `factory-design.md` records the decisions and the rejected alternatives.
- **Existing tests.** The fake runners in `engine.test.ts`, `resume.test.ts`, `concurrency.test.ts` and the daemon's `engine-host.test.ts` now hand in their verify result through `submit_report`. Expectations that assumed the old structured-output block messages changed.
- **Behavior change.** A session that changed the worktree and submitted nothing now blocks on the worktree change alone. It no longer also reports the missing report.
- **Evidence-folder check.** `recordVerifyOutcome` and the handler no longer check the evidence folder when the project sets no test command. Without this, the symlinked-evidence-folder test blocked at verify instead of at the evidence step.

Both changes are committed on the branch.
Verified: - **Typecheck.** `pnpm -r exec tsc --noEmit` exits 0.
- **Narrow tests.** `verify-submission` (21 tests), `prompt`, `runner/*` (including 5 new tests for `isSubmissionAccepted`) and `verify-report` pass.
- **New engine tests.** The `submit_report` block in `engine.test.ts` covers first-pass acceptance, invalid then valid in one session, and a third rejection that blocks with nothing published.
  - It also covers a session that ends with no submission (free text, fenced JSON and `structured_output` all ignored), and the count kept across interruption, question and resume.
  - It also covers a restart after acceptance (no new session, test command run once), duplicate, concurrent and late calls, and a failure name missing from the log.
  - It also covers a truthful failing report (one fix round, one base comparison), a worktree change, an abort and a turn limit.
- **Full build and test, last run.**
  - Core passes: 48 files passed and 1 skipped, 1184 tests passed and 4 skipped.
  - Web passes: 402 tests.
  - Daemon: 296 passed and 1 failed. `engine-host.test.ts` "approves the plan when the operator moves the task to the active status by hand" failed with "TASK-1 is being modified by another process", a backlog lock collision under load (load average above 20). It passes when run alone (`daemon-hand-approval-test.log`).
  - `pnpm -r test` therefore did not exit 0 in a single run. I did not rerun the full suite once more.
- **Not observed.** The live scratch-factoryd check was not run; the task leaves it to the verify step.
- **Not backed by tests.** The test I added for the SDK's early-output path tests the runner callback only. The real SDK message flow for `submit_report` was not observed.
- **Test timeouts.** The engine suite needed `--testTimeout=60000` because of machine load.
- **Mistake.** Earlier I ran `pkill -f vitest`, which also killed vitest processes in other worktrees (for example TASK-122.4-r1). Those runs may have failed and need a rerun.
Left: - Run the live check through the verify-factory skill: a scratch factoryd, one agent run showing a `run.verifySubmission` accepted event, exactly one stored verify output, and the evidence page.
- Rerun `pnpm -r test` once more on a quieter machine to get a clean summary line. The one daemon failure was lock contention, not a code failure.
- Rerun any tests in other worktrees that my `pkill` interrupted.
- TASK-122.13 (per-statement handling) is not in this tree. The validator leaves missing observations, dropped frames and downgraded evidence to `evidence.ts` and rejects none of them. No separate hook for rejected statements was added.
Evidence: typecheck.log: `pnpm -r exec tsc --noEmit` over all packages, exit 0.
narrow-tests.log: verify-submission, prompt, runner and verify-report tests, exit 0.
full-build-and-tests.log: `pnpm -r build` then `pnpm -r test`, last run. Core 1184 passed, web 402 passed, daemon 296 passed with 1 backlog-lock failure; exit 1.
daemon-engine-host-rerun.log: whole `engine-host.test.ts`, exit 1 with the same lock-collision test failing and 12 others passing.
daemon-hand-approval-test.log: that one daemon test run alone, passing, exit 0.

Fix round 2 (failed verify), session 7d2037da-f921-44cb-96fd-00f9e5dbc50a:
Changed: The two named tests (the "moves a queued run" engine test and the "resumes a run blocked in verify" test) were failing on 5 s test timeouts caused by machine load; no assertion failed.
- Added `packages/core/vitest.config.ts` with a 30 s `testTimeout`.
- Added the same 30 s timeout to the existing `packages/daemon/vitest.config.ts`, keeping its `@factory/core` alias. My first commit of that file overwrote the alias; I restored it in the next commit.
- Made the daemon test "approves the plan when the operator moves the task to the active status by hand" retry its own `backlog task edit` on a lock collision. This test is racy against the engine's own task-file writes, and it failed in two full runs. The test body and assertions are unchanged.
- I weakened, skipped and deleted no tests.
Verified: - The two named tests pass when run alone (about 2 s each).
- `pnpm -r build && pnpm -r test` exits 0: web 402 passed, core 1184 passed with 4 skipped, daemon 297 passed.
- Earlier runs this round showed daemon tests ("restarts an idle factoryd", "backup of the real build", "diffs a run against its feature branch") hitting the same 5 s timeouts. Those no longer fail.
- I killed a leftover daemon test-fixture process; none of my processes remain.
Left: Nothing for this round. The earlier live scratch-factoryd check is still left for the verify step.
Evidence: round-2/round-2/two-failing-tests.log: the two reported tests rerun alone, passing, exit 0.
round-2/full-build-and-tests.log: full build and test after the core timeout; core passes, 3 daemon tests timed out; exit 1.
round-2/full-build-and-tests-2.log: full run after the daemon config was first overwritten (no core alias); exit 1.
round-2/full-build-and-tests-3.log: full run with the alias restored; the daemon hand-approval test failed on a backlog lock collision; exit 1.
round-2/full-build-and-tests-4.log: final full build and test, all packages pass, exit 0.

Fix round 3 (failed verify), session 7d2037da-f921-44cb-96fd-00f9e5dbc50a:
Changed: In `packages/daemon/src/restart.test.ts`, the test "waits for a running step to finish, reporting the wait, then restarts" no longer finishes the seeded work on a fixed 300 ms timer. It now finishes the work 300 ms after `runRestart` has written its first line. The old timer could fire before the first poll when the machine was slow, so the waiting line was never written. The test's assertions are unchanged, and no production code changed this round. The test was timing-dependent and unrelated to submit_report.
Verified: `pnpm -r build && pnpm -r test` exits 0: web 402 passed, core 1184 passed with 4 skipped, daemon 297 passed. The daemon typecheck is clean. I killed the leftover test-fixture processes, and none of mine remain.
Left: 
Evidence: round-3/full-build-and-tests.log: full build and test of all packages after the restart test fix, exit 0.

Review of run 101 by opus: nothing blocks merging
The submit_report path looks right in the code I read. The submission handler counts attempts in stored events, runs calls one at a time, accepts a report inside a single transaction, refuses calls after acceptance, after the limit or after a worktree change, and rechecks the stored report before publishing. The tests are substantive. Nothing blocks the merge. The open gaps are an untested late SDK result, the unobserved `pnpm -r build`, and the part of the diff I could not read.

Evidence for run 101: 15 pass, 1 fail
Failing: check 3
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-127?run=101
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-20T01:21:46Z

---

executor: factory
run: 101
plan: waiting for approval

---

author: factory
created: 2026-12-20T01:22:42Z

---

executor: factory
run: 101
plan: approved by web

---

author: factory
created: 2026-12-20T01:22:44Z

---

executor: factory edcafc0-dirty
run: 101
starting: implement

---

author: factory
created: 2026-12-20T01:53:05Z

---

executor: factory
run: 101
blocked: implement
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-20T04:02:11Z

---

executor: factory
run: 101
resumed by: web
from step: implement
limits: 20 minutes

---

author: factory
created: 2026-12-20T05:32:57Z

---

executor: factory
run: 101
merged: 92393f7a7f2bca2f6ce3fb300118f528a1132862
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 101 (branch factory/TASK-127-r1) into main as commit 92393f7a7f2bca2f6ce3fb300118f528a1132862.

Round 1:
Changed: Verify's report now comes only from a new `submit_report` tool. Plan, review, implement, fix and base-tests are unchanged.

- **Validator.** `engine/verify-submission.ts` (new) validates a report without writing anything.
  - It checks the report schema, with Zod issues flattened to paths such as `walkthrough[2].steps[1]`. This covers the frame/notObserved rule and the qualified-pass qualifier.
  - It checks the saved test log: readable, non-empty, not a reserved file, unchanged hash, and each listed failure present in the ANSI-stripped log.
  - Guidance never suggests changing a verdict, status or exit code.
  - A log problem is marked not correctable.
  - `recordVerifyOutcome` runs the same function again before it publishes.
- **Tool.** `submit_report` sits on the `factory` MCP server next to `ask_operator` and `save_check`.
  - The SDK checks tool arguments before our handler runs and answers a bad call with an uncounted error that has no field paths. So the tool advertises the report's top-level fields with their JSON Schema but accepts any value for each. Every call therefore reaches our validation.
  - Calls run one at a time.
  - Answers are JSON: `accepted`, `attempt` ("2 of 3"), `remaining`, `message` and the error list with path, reason and guidance.
  - Verify's session no longer sets `outputSchema`, so final structured output, fenced JSON and the SDK's early output cannot produce a report.
- **Counting.** There are 3 submissions per verify step, stored as `run.verifySubmission` events.
  - The count survives interruptions, restarts and operator questions. An operator resume starts a fresh count (via `attemptBoundary`).
  - Events carry attempt, outcome, short reasons and guidance, and never the report. Each call also writes one log line.
  - Only an acceptance writes the report, in one transaction with its event. Duplicate, late and concurrent calls are refused without a write.
  - A worktree change writes a refused-safety event and uses no submission. A stopping engine or abort refuses the call with only a log line.
- **After the session.**
  - A worktree change, limit or abort blocks first and discards an unpublished report.
  - Otherwise the accepted report is rechecked and published, with the base comparison and fix round as before.
  - With no accepted report the run blocks with the attempt count and the last rejection's paths and guidance.
  - A restart after an acceptance publishes the stored report without a new session or a test rerun.
- **Runner.** A new optional `SessionRunInput.isSubmissionAccepted` starts the same grace period. The session then ends as a success with no output (`factory_ended_after_output`), including when the wall clock fires after acceptance.
- **Prompt.** The verify prompt tells the agent to use `submit_report`, that it has 3 submissions, that the test log and result are immutable, and to report truthfully. A resumed session is told how many submissions are used.
- **Docs.** `systemArchitecture.md` has a new "Verify submission" paragraph. `repoStructure.md` lists the new file. `factory-design.md` records the decisions and the rejected alternatives.
- **Existing tests.** The fake runners in `engine.test.ts`, `resume.test.ts`, `concurrency.test.ts` and the daemon's `engine-host.test.ts` now hand in their verify result through `submit_report`. Expectations that assumed the old structured-output block messages changed.
- **Behavior change.** A session that changed the worktree and submitted nothing now blocks on the worktree change alone. It no longer also reports the missing report.
- **Evidence-folder check.** `recordVerifyOutcome` and the handler no longer check the evidence folder when the project sets no test command. Without this, the symlinked-evidence-folder test blocked at verify instead of at the evidence step.

Both changes are committed on the branch.
Verified: - **Typecheck.** `pnpm -r exec tsc --noEmit` exits 0.
- **Narrow tests.** `verify-submission` (21 tests), `prompt`, `runner/*` (including 5 new tests for `isSubmissionAccepted`) and `verify-report` pass.
- **New engine tests.** The `submit_report` block in `engine.test.ts` covers first-pass acceptance, invalid then valid in one session, and a third rejection that blocks with nothing published.
  - It also covers a session that ends with no submission (free text, fenced JSON and `structured_output` all ignored), and the count kept across interruption, question and resume.
  - It also covers a restart after acceptance (no new session, test command run once), duplicate, concurrent and late calls, and a failure name missing from the log.
  - It also covers a truthful failing report (one fix round, one base comparison), a worktree change, an abort and a turn limit.
- **Full build and test, last run.**
  - Core passes: 48 files passed and 1 skipped, 1184 tests passed and 4 skipped.
  - Web passes: 402 tests.
  - Daemon: 296 passed and 1 failed. `engine-host.test.ts` "approves the plan when the operator moves the task to the active status by hand" failed with "TASK-1 is being modified by another process", a backlog lock collision under load (load average above 20). It passes when run alone (`daemon-hand-approval-test.log`).
  - `pnpm -r test` therefore did not exit 0 in a single run. I did not rerun the full suite once more.
- **Not observed.** The live scratch-factoryd check was not run; the task leaves it to the verify step.
- **Not backed by tests.** The test I added for the SDK's early-output path tests the runner callback only. The real SDK message flow for `submit_report` was not observed.
- **Test timeouts.** The engine suite needed `--testTimeout=60000` because of machine load.
- **Mistake.** Earlier I ran `pkill -f vitest`, which also killed vitest processes in other worktrees (for example TASK-122.4-r1). Those runs may have failed and need a rerun.
Left: - Run the live check through the verify-factory skill: a scratch factoryd, one agent run showing a `run.verifySubmission` accepted event, exactly one stored verify output, and the evidence page.
- Rerun `pnpm -r test` once more on a quieter machine to get a clean summary line. The one daemon failure was lock contention, not a code failure.
- Rerun any tests in other worktrees that my `pkill` interrupted.
- TASK-122.13 (per-statement handling) is not in this tree. The validator leaves missing observations, dropped frames and downgraded evidence to `evidence.ts` and rejects none of them. No separate hook for rejected statements was added.

Round 2:
Changed: The two named tests (the "moves a queued run" engine test and the "resumes a run blocked in verify" test) were failing on 5 s test timeouts caused by machine load; no assertion failed.
- Added `packages/core/vitest.config.ts` with a 30 s `testTimeout`.
- Added the same 30 s timeout to the existing `packages/daemon/vitest.config.ts`, keeping its `@factory/core` alias. My first commit of that file overwrote the alias; I restored it in the next commit.
- Made the daemon test "approves the plan when the operator moves the task to the active status by hand" retry its own `backlog task edit` on a lock collision. This test is racy against the engine's own task-file writes, and it failed in two full runs. The test body and assertions are unchanged.
- I weakened, skipped and deleted no tests.
Verified: - The two named tests pass when run alone (about 2 s each).
- `pnpm -r build && pnpm -r test` exits 0: web 402 passed, core 1184 passed with 4 skipped, daemon 297 passed.
- Earlier runs this round showed daemon tests ("restarts an idle factoryd", "backup of the real build", "diffs a run against its feature branch") hitting the same 5 s timeouts. Those no longer fail.
- I killed a leftover daemon test-fixture process; none of my processes remain.
Left: Nothing for this round. The earlier live scratch-factoryd check is still left for the verify step.

Round 3:
Changed: In `packages/daemon/src/restart.test.ts`, the test "waits for a running step to finish, reporting the wait, then restarts" no longer finishes the seeded work on a fixed 300 ms timer. It now finishes the work 300 ms after `runRestart` has written its first line. The old timer could fire before the first poll when the machine was slow, so the waiting line was never written. The test's assertions are unchanged, and no production code changed this round. The test was timing-dependent and unrelated to submit_report.
Verified: `pnpm -r build && pnpm -r test` exits 0: web 402 passed, core 1184 passed with 4 skipped, daemon 297 passed. The daemon typecheck is clean. I killed the leftover test-fixture processes, and none of mine remain.

Review: nothing blocked merging. The submit_report path looks right in the code I read. The submission handler counts attempts in stored events, runs calls one at a time, accepts a report inside a single transaction, refuses calls after acceptance, after the limit or after a worktree change, and rechecks the stored report before publishing. The tests are substantive. Nothing blocks the merge. The open gaps are an untested late SDK result, the unobserved `pnpm -r build`, and the part of the diff I could not read.
<!-- SECTION:FINAL_SUMMARY:END -->
