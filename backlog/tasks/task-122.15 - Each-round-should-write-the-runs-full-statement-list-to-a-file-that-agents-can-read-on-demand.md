---
id: TASK-122.15
title: >-
  Each round should write the run's full statement list to a file that agents
  can read on demand
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:51:06Z'
updated_date: '2026-12-21T19:11:09Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.3
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 120500
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From round 2 the prompts list only the run's open problems and choices and the operator's statements (TASK-122.3), which keeps them short. Two things are lost. An agent that needs earlier context, such as a closed problem or an earlier verdict, has nowhere to find it. And the design lets a 'not addressed' verdict reopen a closed problem when a later round undoes a fix, but the reviewer is never given a closed problem's id, so it can only raise a new problem and the history is lost. The user chose a file of the whole run's statements over a lookup command (2026-12-13) because it is the least work and reaches both the Claude and the Codex runner. The user also wants to know whether agents read it without need or read far more than they use, in which case a targeted lookup or search would replace it. See 'Threads', build step 2 and open point 4 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each round, before its steps start, factory writes a file in the run's evidence folder holding every statement of the run so far, closed and replaced ones included, each with its id, kind, author, round, title, body, status and what it replies to or replaces
- [x] #2 The verify, review and fix prompts give the file's path, say what it holds, and tell the agent to read it only when the statements listed in the prompt are not enough
- [x] #3 The review and verify prompts tell the agent to answer a closed problem that a later change has undone with a not addressed verdict on its id, and not to raise it as a new problem
- [x] #4 Factory accepts a reference to any statement id of the same run, checked against the statements table and never against the file, and still rejects an id that is not in the run
- [ ] #5 The file is plain markdown at an absolute path in the run's evidence folder, readable without any runner-specific tool, and the Claude runner's verify and review agents read it in the live run; the Codex runner has no code in this repo yet, so its read is checked by design only
- [ ] #6 Tests cover the file's content after a problem closes and after one reopens, and a reopen by an id that was not listed in the prompt; a live run in a scratch factoryd shows a reviewer reopening a closed problem by id
- [ ] #7 The task notes record, for the live run, which steps read the file, how many tool calls that took and roughly how many tokens, so the user can judge whether a targeted lookup is needed
- [x] #8 Statements inspector (TASK-122.16) — For one prompt attempt, distinguish inline statements from those available only through the referenced round file. Show the file reference and check an omitted closed thread by ID. File availability alone is no evidence of a read. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 91 verification plan

### Implementation plan

## Findings in this checkout (re-read on the current base)

- Statements live in the `statements` table; `store.listStatements(runId)` returns them. The engine builds prompt threads in `RunEngine.threadsFor` (engine.ts ~1747) and passes them to the verify (~1559), review (~1662) and fix (~1324) prompt builders via `ThreadsContext` (`engine/threads.ts`: `threadsBlock`, `threadsPromptSection`).
- The gap: `recordReviewStatements` (engine.ts ~1725) builds `given` from the threads the prompt listed, and `reviewVerdictRows` (statements.ts ~417) rejects any other id. A closed thread is never listed, so a reviewer cannot reopen it. `openThreads` already reopens on a later `not addressed` verdict (latest wins).
- Only the Claude runner (`SdkSessionRunner`) exists. No Codex runner code exists here, so criterion 5 is met by design: a plain file at an absolute path, no runner-specific tool.
- The base has no statements inspector and no record of what a prompt listed, so the data for criterion 8 is created here.
- `steps` has an `output` column; migrations are an ordered list in `store/migrations.ts`.

## Steps

1. **Constants** (`engine/constants.ts`): add `STATEMENTS_FILE = "statements.md"`. Add it next to `EVIDENCE_FILE` to the reserved names, so verify cannot save or cite it.
2. **File writer** (new `engine/statements-file.ts` and `statements-file.test.ts`):
   - `formatStatementsFile(statements)`: a short header saying what the file holds, then every statement in ref order (closed and replaced included), each with a heading by ref and lines for kind, author, round, title, status, severity, next, replies to, replaces, about, and the full body (no cut). For problems and choices add an open or closed line from `openThreads`.
   - `writeStatementsFile(factoryHome, runId, statements)`: writes `<evidence root>/statements.md` via temp file and rename; returns the absolute path.
3. **Engine** (`engine.ts`): private `statementsFileFor(runId, round)`. It does nothing for round 1 or for a run with no should rows (same test as `threadsFor`). Otherwise it rewrites the file from `store.listStatements(runId)`. Call it at the start of the fix, verify and review steps, so the review's file includes verify's and factory's rows of the same round. A write failure is logged and the step goes on without the path in its prompt.
4. **Prompts**: add `statementsFile?: string` to `ThreadsContext`, set by `threadsFor`. `threadsBlock` and `buildFixPrompt` emit one more block when it is set, even with no open thread: the path, what it holds, and "read it only when the statements listed above are not enough".
   - `THREADS_REVIEW_INSTRUCTION`: a closed problem or choice in the file that a later change has undone is answered with a `not addressed` verdict on its id in `threadVerdicts`, not raised as a new problem.
   - `THREADS_VERIFY_INSTRUCTION`: same rule worded for verify, which writes no thread verdicts: do not raise it as a new problem; name the id in the notes.
   - Change "Use an id only from the list above" and the `threadVerdicts` schema description to "an id from the list above or from the file".
5. **Accept any id of the run** (criterion 4): `reviewVerdictRows(verdicts, knownRefs, author)` takes the refs of all statements of the run read from the table (`store.listStatements(runId).map(s => s.ref)`), never from the file. `recordReviewStatements` passes that set and still derives `unanswered` from the listed threads for its log line. An id not in the run is rejected and logged. Accepted verdicts are written with `replyTo: [id]`.
6. **Record what each prompt listed** (criterion 8):
   - New migration adds `steps.prompt_statements TEXT` (JSON, null default). Add `promptStatements` to `Step` and `StepPatch`, mapped in `store.ts`.
   - In the verify, review and fix step callbacks, after `threadsFor` and `statementsFileFor`, call `store.updateStep(step.id, { promptStatements: { file, inline: [refs the prompt text lists] } })`. Refs come from the same `ThreadsContext` given to the prompt builder, so record and prompt cannot differ. No file and no statements stores null.
   - In `statements-file.ts`: `promptStatementView(allStatements, record)` returns `{ file, inline, fileOnly }` (`fileOnly` = every statement of the run created before the step that the prompt did not list). `classifyStatementId(allStatements, record, id)` returns `inline`, `file only` or `not in run`, reading the table, never the file.
   - No UI and no HTTP endpoint here; TASK-122.16 owns them. The record states only what the prompt offered; a read is evidenced only by transcript tool calls (criterion 7).
7. **Tests**:
   - `statements-file.test.ts`: content after a problem closes with `confirmed` (still listed, with verdict, title, body, status), after a later `not addressed` (shows open), a replaced statement and a replies-to line; atomic write returns an absolute path inside the evidence folder; `promptStatementView` and `classifyStatementId` for inline, file only and unknown ids.
   - `statements.test.ts`: `reviewVerdictRows` accepts an in-run id the prompt did not list and rejects one not in the run.
   - `engine.test.ts`: review answers a closed problem by an unlisted id with `not addressed`, `openThreads` lists it next round; unknown id logged and dropped while other verdicts are kept; id still accepted with the file deleted; file exists at round 2 and not in round 1; no should rows means no file and null record; unwritable evidence folder logs and omits the path; step row stores `promptStatements`.
   - Migration and store test for the new column round trip.
   - `review.test.ts`, `prompt.test.ts`, `fix.test.ts`: path, read-only-when-needed sentence, and (review, verify) the reopen instruction; no block when `statementsFile` is unset.
   - Reserved name test: a verify report citing `statements.md` is refused.
8. **Docs**: `run-statements.md` (build step 2, "Reopening in production" becomes built, a "Build decisions (TASK-122.15)" section with location, format, rewrite points, accepted-id rule, stored prompt record, rejected alternatives such as checking ids against the file and a lookup command, and open point 4 status). Update `factory-design.md` where it describes the id rule or build step 2. Update `systemArchitecture.md` (engine, evidence folder layout, steps column) and `repoStructure.md` (new file) or record why none is needed.
9. **Live run and notes**: per the verification plan. Record in the task notes which steps read the file, tool calls and rough tokens, and the `pnpm -r test` summary line.

### Verification plan

### Approach

I will read `.claude/skills/verify-factory/SKILL.md` and `features/README.md` (task-page.md, plan-approval.md) first. Live checks use that skill: `launch.sh`, `seed-agent-task.sh plain`, `drive.py` (`snap`, `api`), `factory approve`, `factory reply`, `sqlite3 -readonly` on the scratch `state.db`, and `cleanup.sh`. The scratch factoryd uses its own home and port; the user's factoryd on port 4747 is not touched and I will check its pid before and after.

Cost: one run through 3 rounds on Haiku, about $0.2 per round, so about $0.6 to $1.0 in total, inside the $2 live-check allowance. The scratch `config.yml` and `factory.yml` `perRunUsd` (0.5 by default) is raised to 1.5 in the scratch copy only, because 3 rounds would hit the 0.5 cap. I will run no other paid checks.

Criteria are numbered as after the change: 5 is amended, the others are unchanged.

### Checks per criterion

- Criterion 1 (file each round): unit tests on file content for a run with a closed and a replaced statement; live: `cat <home>/runs/<id>/evidence/statements.md` after round 2 compared with `sqlite3 -readonly <home>/state.db "select ref,kind,author,round,title,status,reply_to,replaces from statements where run_id=<id>"`.
- Criterion 2 (prompts name the file): prompt unit tests for verify, review and fix (path, description, read-only-if-needed sentence); live: the same text in the round-2 session transcripts.
- Criterion 3 (reopen instruction): prompt unit tests for the review and verify instruction and the schema description; live: the reviewer output with `threadVerdicts`.
- Criterion 4 (any id of the run, checked against the table): unit and engine tests with an id absent from the prompt but in the table (accepted), an id not in the table (rejected and logged), and the file deleted before recording (still accepted).
- Criterion 5 (amended): test that the file is plain markdown at an absolute path inside the evidence folder; live: Claude runner review (read-only tools) and verify agents read it, shown by transcript tool calls. The Codex runner has no code here, so its read is reported as not verified; this is stated in the notes.
- Criterion 6 (tests and live reopen): the tests listed in the plan, plus a live scratch run: launch, `seed-agent-task.sh plain`, approve the plan, round 1 to awaiting-human, send back twice (the second asks to undo an earlier fix), and watch the reviewer reopen a closed problem by id. Haiku may raise no problem in round 1; then the send-back comments steer it. If the reopen still cannot be produced it is reported as not achieved, with what was seen. Evidence: `drive.py snap` of the task page cropped to the problem lines (with the `-full.png` companion), the sqlite rows of the reopening verdict, and the API response from `drive.py api`.
- Criterion 7 (read counts in notes): from the live transcripts, count per step the tool calls that read `statements.md`; estimate tokens as file characters divided by 4 times the number of reads, plus the step's total tool calls for context. The numbers go in the task notes.
- Criterion 8 (inspector data): unit tests for `promptStatementView` and `classifyStatementId`; an engine test that the step row stores inline refs and the file path; live: the `prompt_statements` value of the round-3 review step, and the helper output showing the closed problem as file only. The UI check stays with TASK-122.16 because no inspector exists on this base; the notes say so.
- DoD 1: read the diff of systemArchitecture.md and repoStructure.md, or the recorded reason.
- DoD 2: read the diff of factory-design.md and run-statements.md.
- DoD 3: run the narrowest touched test files with `pnpm --filter core test`, then `pnpm -r test` once at the end, and put the summary line in the notes.

### Edge cases

Round 1 (no file); run with no should rows (no file, null record); unwritable evidence folder (logged, step continues, no path in prompt); unknown id `s9999`; verify report citing `statements.md` (refused as reserved); open of an existing database through the new migration.

### Nearby features to re-check

The task page Evidence region for a run with rows (ids, earlier open problems, "raised in round N") and the new file in the evidence listing and opening via `?artifact=statements.md`; Approve writing `approved while open`; `reconcileOwnProblems`; the fix prompt's "Open problems to fix" section. After the live run, run `cleanup.sh` and confirm port 4747 is unchanged and the evidence folder remains.

### Scenarios

1. Round 2 prompts offer the file
   - One-line spec: A verify, review or fix agent in round 2 sees the file path and when to read it.
   - Steps:
     1. The run reaches round 2 through a send-back.
     2. Read the round-2 verify, review and fix session transcripts.
     3. Each names <home>/runs/<id>/evidence/statements.md, says what it holds, and says to read it only when the listed statements are not enough.
2. Round 1 has no file block
   - One-line spec: Nothing new appears when no earlier statements exist.
   - Steps:
     1. Read the round-1 verify and review prompts.
     2. There is no statements-file block in them.
     3. The evidence folder has no statements.md before round 2.
3. File after a problem closes
   - One-line spec: A closed problem stays in the file with its verdict.
   - Steps:
     1. A round-1 review problem exists.
     2. The round-2 review answers confirmed.
     3. The file written for round 3 lists the problem and its confirmed verdict with id, kind, author, round, title, body, status and replies-to, and marks the problem closed.
4. Reopen by an unlisted id
   - One-line spec: The reviewer answers a closed problem by id with not addressed.
   - Steps:
     1. The problem is closed.
     2. The operator sends back asking to undo the fix.
     3. The round-3 review prompt does not list the problem but the file does.
     4. The review returns threadVerdicts with that id and not addressed.
     5. A new verdict row replies to the id, and the problem is open in the next prompt and on the evidence page.
5. Unknown id dropped
   - One-line spec: An id not in the run is rejected and logged.
   - Steps:
     1. A review returns a verdict on s9999.
     2. No statement row is written for it.
     3. The log says factory did not list it, and other verdicts in the same output are kept.
6. Id check reads the table
   - One-line spec: Deleting the file does not change which ids are accepted.
   - Steps:
     1. Delete statements.md before the review result is recorded (engine test).
     2. A verdict on a closed problem id is still accepted.
7. Run with no should rows
   - One-line spec: A run started before the statements table behaves as before.
   - Steps:
     1. Run an old-style run in a test.
     2. No file is written and no prompt block appears.
     3. promptStatements is null on its steps.
8. File write fails
   - One-line spec: The step still runs when the file cannot be written.
   - Steps:
     1. Make the evidence folder unwritable in a test.
     2. The error is logged.
     3. The prompt omits the path and the step completes.
9. Verify tries to save statements.md
   - One-line spec: The file name is reserved.
   - Steps:
     1. A verify report cites statements.md as an artifact.
     2. The evidence step refuses it as a reserved name.
10. Inspector data for one prompt attempt
   - One-line spec: The stored record separates inline from file-only statements and checks an omitted closed thread by id.
   - Steps:
     1. After the round-3 review of the reopen scenario, read the step's prompt_statements with sqlite3.
     2. Open threads and operator statements are inline, the closed problem is file only, and the file path is present.
     3. classifyStatementId returns file only for the closed problem, inline for a listed one, not in run for s9999.
     4. A read is counted only from transcript tool calls, never inferred from the record.
11. File in the evidence listing
   - One-line spec: A person can open the file from the task page.
   - Steps:
     1. Open /p/vf-demo/t/<TASK-ID>?artifact=statements.md in the scratch app via drive.py snap.
     2. The page shows the markdown and no error banner.

### Expected methods

- AC 1: test
- AC 2: test
- AC 3: test
- AC 4: test
- AC 5: observed
- AC 6: observed
- AC 7: observed
- AC 8: test
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 91 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 1bc871ec-4849-4a20-b123-ad98f2f8986f:
Changed: From round 2, factory writes `statements.md` into the run's evidence folder at the start of the fix, verify and review steps.
- The file lists every statement of the run with id, kind, author, round, title, status, severity, next, replies to, replaces, about, an open or closed line for problems and choices, and the full body. Closed and replaced statements are included. It is written through a temp file and a rename. Round 1 and runs with no should rows get no file and no new prompt text. A failed write is logged and the step goes on without the path in its prompt.
- The verify, review and fix prompts give the path, say what it holds, and say to read it only when the listed statements are not enough. The review prompt tells the agent to answer a closed problem that a later change undid with `not addressed` on its id. The verify prompt tells the agent not to raise it as a new problem and to name its id in the report. The review schema description and the "use an id only from..." sentence were updated to match.
- `recordReviewStatements` now checks verdict ids against every statement of the run, read from the table and never from the file. An id not in the run is logged and dropped, and the other verdicts are kept.
- New migration 12 adds `steps.prompt_statements` (JSON `{file, inline}`). Each verify, review and fix step stores what its prompt offered, taken from the same context given to the prompt builder.
- `promptStatementView` and `classifyStatementId` in `engine/statements-file.ts` tell inline from file-only statements and check an omitted closed thread by id from the table. The inspector UI and HTTP endpoint are left to TASK-122.16.
- `statements.md` is a reserved evidence name, so verify cannot save or cite it.
- Docs updated: `run-statements.md` (new build-decisions section, build step 2 and open point 4), `factory-design.md`, `systemArchitecture.md` and `repoStructure.md`.
Verified: - `pnpm -r typecheck` exits 0.
- The narrow test files pass: the new `statements-file.test.ts`, `statements`, `prompt`, `review`, `fix`, `evidence`, `threads` and the store tests.
- `pnpm -r test` exits 0. Summary lines: core 51 files passed, 1 skipped, 1289 tests passed, 3 skipped. Daemon 27 files, 272 tests passed. Web 32 files, 401 tests passed.
- Engine tests cover:
  - no file and no record in round 1;
  - the file and the prompt text in round 2;
  - a closed problem listed in the round-3 file with its verdict and marked closed;
  - a reopen by an id the prompt did not list, with the problem open again afterwards;
  - the stored prompt record, with `classifyStatementId` giving `file only` and `not in run`;
  - a verdict still accepted after the file is deleted, with `s9999` dropped and logged;
  - an unwritable file path (logged, path omitted from the prompts, step completes);
  - a run with no should rows (no file, null records);
  - a verify report citing `statements.md` (refused as reserved).
- I did not check Codex at all, since this repo has no Codex runner code.
Left: - Live scratch factoryd run (verify-factory skill, 3 rounds on Haiku, `perRunUsd` raised to 1.5 in the scratch copy only): a reviewer reopening a closed problem by id, and `statements.md` opening in the web app with `?artifact=statements.md`. Not done, so criteria 5 and 6 (live part) are unverified.
- Criterion 7: per-step read counts, tool calls and rough tokens for the task notes can only come from that live run's transcripts. None recorded yet.
- The Codex runner's read is unverified by design.
- TASK-122.16 owns the inspector UI and HTTP exposure of `prompt_statements`.
- I did not run lint, because no lint script is defined in the repo.
Evidence: - /Users/josh/.factory/runs/91/evidence/typecheck.log: `pnpm -r typecheck` output with its exit code (0).
- /Users/josh/.factory/runs/91/evidence/core-narrow-tests.log: the narrow core test files for the touched areas, exit code 0.
- /Users/josh/.factory/runs/91/evidence/full-test.log: the full `pnpm -r test` run across core, daemon and web, exit code 0.

Review of run 91 by opus: blocks merging
The statements file, prompt text, id check against the table and per-step prompt record are built and tested, but the live reviewer still raised a duplicate instead of reopening s41, so criterion 6 (live reopen by id) is not met. Widening the accepted ids also lets a review verdict, even 'confirmed', on a should or a verify verdict mark that should not met. Both are red and go to fix.

Fix round 2 (review), session 1bc871ec-4849-4a20-b123-ad98f2f8986f:
Changed: - Review verdicts are now stored only for problem and choice ids of the run (read from the table). An id of a should, verdict or note is logged and dropped, so a thread verdict can no longer flip a should to not met (s103).
- The review prompt now says to look in the statements file for a closed problem or choice with the same substance before raising any problem, and to reopen it by id (problem and choice ids only). The `problems` schema description says the same (s104).
- The `threadsFor` doc comment is back above `threadsFor`; `promptThreads` keeps its own (s105).
- Docs updated for the narrower id rule.
Verified: `pnpm -r typecheck` and `pnpm -r test` both pass (exit 0, saved log). A new engine test has the review answer a should id with `confirmed`: no verdict row is written, the drop is logged, and the should stays met. The existing tests for a reopen by an unlisted closed problem id and for a dropped `s9999` still pass.
Left: I did not rerun the live scratch reopen (s104), because the instructions leave live runs to the verify step. Whether the stronger prompt makes a Haiku reviewer reopen by id is untested. The $2.62 spend (s106) is for the operator to accept.
Evidence: /Users/josh/.factory/runs/91/evidence/round-2/typecheck-and-full-test.log: `pnpm -r typecheck && pnpm -r test` output with exit code 0.
Verdicts:
- s103: addressed, Only problem and choice ids are accepted; other ids are logged and dropped. New engine test covers a confirmed verdict on a should.
- s104: addressed, Strengthened the review instruction and the problems schema description to check the file for a matching closed problem and reopen it by id. The live rerun is left to verify, so the effect on Haiku is unproven.
- s105: addressed, Moved the original doc comment back above threadsFor.

Fix round 3 (merge conflict), session 1bc871ec-4849-4a20-b123-ad98f2f8986f:
Changed: Merged `feature/TASK-122` into the branch and resolved all six conflicts. The merge is committed (abaf104).
- `statements.ts`: `reviewVerdictRows` now takes a set of answerable ids (the run's problems and choices, from the table), plus the merged branch's `existing` and `listed` parameters. Withdrawals and replacements still check against the ids the prompt listed. The round 2 rule that only problem and choice ids are accepted is kept.
- `engine.ts`: `recordReviewStatements` uses the merged branch's replacement and withdrawal checks together with the answerable-id set. The imports from both sides are combined.
- `review.ts`: the review instruction keeps the other branch's replace and withdraw text, with "from the list above or from the statements file" added.
- `threads.ts`: `ThreadsContext` keeps both `statementsFile` and `viewerRole`.
- `run-statements.md` and `repoStructure.md`: both sides kept, and the status line now names TASK-122.7 and TASK-122.15.
Verified: `pnpm -r typecheck && pnpm -r test` exits 0 on the merged tree. A search for conflict markers finds none. This includes the new tests from both branches.
Left: The live reopen run (s104) and the overspend (s106) are still open for the verify step and the operator.
Evidence: /Users/josh/.factory/runs/91/evidence/round-3/typecheck-and-full-test.log: `pnpm -r typecheck && pnpm -r test` on the merged tree, exit code 0.
Verdicts:
- s113: addressed, All six conflicts resolved, both branches' changes kept, merge committed, and typecheck plus the full test run pass.

Review of run 91 by opus: blocks merging
The fixes for s103 (should ids now dropped) and s105 (threadsFor's doc comment restored) hold. The widened id check still lets a review `confirmed` close a red problem from verify or factory in the same round, which stops the automatic fix round, so that is a new red problem for fix. The live reopen for AC 6 still failed with Haiku, and the operator now has to decide whether to accept the test evidence or pay for another attempt.

Fix round 4 (review), session 1bc871ec-4849-4a20-b123-ad98f2f8986f:
Changed: - Narrowed which ids a review verdict can answer in `recordReviewStatements`. A listed thread takes any status. An unlisted id counts only if it is a problem or choice from an earlier round, and not a problem written by verify or factory. For those unlisted ids only `not addressed` or `partly addressed` is stored.
- A `confirmed` on an unlisted closed id is logged and dropped. Same-round problems, verify's and factory's own problems, shoulds, verdicts and notes are also dropped. This keeps the open red problems that start the automatic fix round, and stops `reconcileOwnProblems` re-adding duplicates.
- Added two engine tests (same-round and own-role problems dropped; `confirmed` on a closed unlisted problem dropped while `not addressed` is kept). Updated the accepted-ids paragraph in `run-statements.md`.
Verified: `pnpm -r typecheck && pnpm -r test` run from the repo root exits 0 (saved log). The new engine tests pass. The earlier `typecheck-and-full-test.log` run exited 1 because it ran from `_memory` (wrong directory), and its log was not saved; I reran from the repo root.
Left: s168 (no live closed-problem reopen shown) and s106 (overspend) are operator decisions: accept AC 6 on tests alone, fund another live run with a stronger review model, or split it out. I did not run a live check.
Evidence: /Users/josh/.factory/runs/91/evidence/round-4/check-run.log: `pnpm -r typecheck && pnpm -r test` from the repo root, exit code 0.
Verdicts:
- s167: addressed, Unlisted ids are accepted only for closed problems and choices from earlier rounds, excluding verify's and factory's own problems, and only with not addressed or partly addressed. Everything else is logged and dropped. Two new engine tests cover it.

Review of run 91 by opus: blocks merging
The s167 fix is correct and tested: unlisted ids are accepted only for earlier-round closed threads, only with a reopening status, and never for verify's or factory's own problems. Two yellow gaps remain. The AC8 helper classifyStatementId has no time bound, so it reports rows written after the prompt as file-only. The AC7 read counts have no token estimate. The live reopen of a closed problem (s168) still needs the operator's decision.

Evidence for run 91: 12 pass, 1 fail
Failing: AC 6
The review still blocks merging after 2 automatic fix rounds.
Final review:
## 1. Acceptance criteria gaps

- **The AC8 helper (inspector data) misclassifies later rows (yellow, fix).** `classifyStatementId` has no time bound. Any unlisted id of the run returns "file only", including rows written after the prompt such as the step's own verdicts. `promptStatementView` has an optional `existedBefore` bound, but nothing passes it, and the record stores no write time. Factory rewrites the file at every step, so the file on disk cannot answer the question afterwards either. TASK-122.16 will build on these helpers.
- **AC7 (read counts in the notes) has no token estimate (yellow, verify).** The report gives read counts and tool-call totals only. The plan said to estimate tokens as file characters divided by 4, times the reads. The user needs that number to decide whether a targeted lookup should replace the file.

## 2. Project rules (CLAUDE.md, checked; no AGENTS.md was checked)

DesignsAreTheRecord (design decisions go in the design document): followed. run-statements.md gains a TASK-122.15 build decisions section with rejected alternatives, and no Backlog decision record was added. The new file name is a constant (`STATEMENTS_FILE`), so the no-magic-values rule is met. I found no rule broken.

## 3. Changes the task did not ask for

All of the following belong to the task's scope and are harmless:

- The reserved-name addition in `isReserved`.
- The changed review schema descriptions.
- The `steps.prompt_statements` column (migration 12).

## 4. What the verification plan missed

- No test covers an id created after the prompt in `classifyStatementId`.
- No test or check covers a `not addressed` verdict on a replaced or withdrawn problem. Factory accepts it (it is in `reopenable`), but `openThreads` keeps it closed through `isClosedByChange`, so the verdict does nothing and no log line says so (green).

## 5. Bugs and weak tests

The s167 fix holds. Same-round rows and verify's and factory's own problems can no longer be closed by an unlisted verdict, and the new engine tests would catch a regression. Beyond that, I found only the replaced or withdrawn reopen gap above.

## Disagreements with verify

AC7 is marked "qualified pass", but the token half of the criterion is missing, so I would call it incomplete.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.15?run=91
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T18:53:02Z

---

executor: factory
run: 91
plan: waiting for approval

---

author: factory
created: 2026-12-20T08:56:19Z

---

executor: factory
run: 91
plan: sent back by web; revising to version 2
comment: replan against updated target branch base

---

author: factory
created: 2026-12-20T08:57:25Z

---

executor: factory
run: 91
plan: waiting for approval

---

author: factory
created: 2026-12-21T06:55:31Z

---

executor: factory
run: 91
plan: sent back by web; revising to version 3
comment: replan (factory process updated since original run)

---

author: factory
created: 2026-12-21T06:56:20Z

---

executor: factory
run: 91
plan: waiting for approval

---

author: factory
created: 2026-12-21T07:16:52Z

---

executor: factory
run: 91
plan: approved by web
acceptance criteria proposed to amend:
- 5. Agents run through the Claude runner and through the Codex runner can both read the file -> The file is plain markdown at an absolute path in the run's evidence folder, readable without any runner-specific tool, and the Claude runner's verify and review agents read it in the live run; the Codex runner has no code in this repo yet, so its read is checked by design only

---

author: factory
created: 2026-12-21T07:21:40Z

---

executor: factory 810c667-dirty
run: 91
starting: implement

---

author: factory
created: 2026-12-21T08:06:03Z

---

executor: factory
run: 91
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-21T08:06:21Z

---

executor: factory
run: 91
resumed by: web
from step: verify
limits: 30 minutes

---

author: factory
created: 2026-12-21T08:09:26Z

---

executor: factory
run: 91
question: Live scratch run so far (about $1.66 of the $2 allowance): a review problem s41 was raised in round 3 and closed (confirmed) in round 4, and reviewers in rounds 2, 3 and 4 read statements.md (2 reads each, none in the verify steps). The one thing missing is the reopen: a round 5 where the operator asks to undo the fix and the reviewer answers s41 with not addressed by id. That round costs about $0.45 on Haiku, taking the total to about $2.1, over the $2 cap. Options: (A) approve about $0.5 more spend so I run round 5; (B) do not run it, and I report acceptance criterion 6's live reopen as not achieved, with the unit and engine tests as the only proof of reopen. Which?

---

author: factory
created: 2026-12-21T08:10:54Z

---

executor: factory
run: 91
reply: A

---

author: factory
created: 2026-12-21T19:11:03Z

---

executor: factory
run: 91
merged: e164495e1c44a9dca08fce32ca202ead9c772855
branch: feature/TASK-122
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 91 (branch factory/TASK-122.15-r1) into feature/TASK-122 as commit e164495e1c44a9dca08fce32ca202ead9c772855.

Round 1:
Changed: From round 2, factory writes `statements.md` into the run's evidence folder at the start of the fix, verify and review steps.
- The file lists every statement of the run with id, kind, author, round, title, status, severity, next, replies to, replaces, about, an open or closed line for problems and choices, and the full body. Closed and replaced statements are included. It is written through a temp file and a rename. Round 1 and runs with no should rows get no file and no new prompt text. A failed write is logged and the step goes on without the path in its prompt.
- The verify, review and fix prompts give the path, say what it holds, and say to read it only when the listed statements are not enough. The review prompt tells the agent to answer a closed problem that a later change undid with `not addressed` on its id. The verify prompt tells the agent not to raise it as a new problem and to name its id in the report. The review schema description and the "use an id only from..." sentence were updated to match.
- `recordReviewStatements` now checks verdict ids against every statement of the run, read from the table and never from the file. An id not in the run is logged and dropped, and the other verdicts are kept.
- New migration 12 adds `steps.prompt_statements` (JSON `{file, inline}`). Each verify, review and fix step stores what its prompt offered, taken from the same context given to the prompt builder.
- `promptStatementView` and `classifyStatementId` in `engine/statements-file.ts` tell inline from file-only statements and check an omitted closed thread by id from the table. The inspector UI and HTTP endpoint are left to TASK-122.16.
- `statements.md` is a reserved evidence name, so verify cannot save or cite it.
- Docs updated: `run-statements.md` (new build-decisions section, build step 2 and open point 4), `factory-design.md`, `systemArchitecture.md` and `repoStructure.md`.
Verified: - `pnpm -r typecheck` exits 0.
- The narrow test files pass: the new `statements-file.test.ts`, `statements`, `prompt`, `review`, `fix`, `evidence`, `threads` and the store tests.
- `pnpm -r test` exits 0. Summary lines: core 51 files passed, 1 skipped, 1289 tests passed, 3 skipped. Daemon 27 files, 272 tests passed. Web 32 files, 401 tests passed.
- Engine tests cover:
  - no file and no record in round 1;
  - the file and the prompt text in round 2;
  - a closed problem listed in the round-3 file with its verdict and marked closed;
  - a reopen by an id the prompt did not list, with the problem open again afterwards;
  - the stored prompt record, with `classifyStatementId` giving `file only` and `not in run`;
  - a verdict still accepted after the file is deleted, with `s9999` dropped and logged;
  - an unwritable file path (logged, path omitted from the prompts, step completes);
  - a run with no should rows (no file, null records);
  - a verify report citing `statements.md` (refused as reserved).
- I did not check Codex at all, since this repo has no Codex runner code.
Left: - Live scratch factoryd run (verify-factory skill, 3 rounds on Haiku, `perRunUsd` raised to 1.5 in the scratch copy only): a reviewer reopening a closed problem by id, and `statements.md` opening in the web app with `?artifact=statements.md`. Not done, so criteria 5 and 6 (live part) are unverified.
- Criterion 7: per-step read counts, tool calls and rough tokens for the task notes can only come from that live run's transcripts. None recorded yet.
- The Codex runner's read is unverified by design.
- TASK-122.16 owns the inspector UI and HTTP exposure of `prompt_statements`.
- I did not run lint, because no lint script is defined in the repo.

Round 2:
Changed: - Review verdicts are now stored only for problem and choice ids of the run (read from the table). An id of a should, verdict or note is logged and dropped, so a thread verdict can no longer flip a should to not met (s103).
- The review prompt now says to look in the statements file for a closed problem or choice with the same substance before raising any problem, and to reopen it by id (problem and choice ids only). The `problems` schema description says the same (s104).
- The `threadsFor` doc comment is back above `threadsFor`; `promptThreads` keeps its own (s105).
- Docs updated for the narrower id rule.
Verified: `pnpm -r typecheck` and `pnpm -r test` both pass (exit 0, saved log). A new engine test has the review answer a should id with `confirmed`: no verdict row is written, the drop is logged, and the should stays met. The existing tests for a reopen by an unlisted closed problem id and for a dropped `s9999` still pass.
Left: I did not rerun the live scratch reopen (s104), because the instructions leave live runs to the verify step. Whether the stronger prompt makes a Haiku reviewer reopen by id is untested. The $2.62 spend (s106) is for the operator to accept.

Round 3:
Changed: Merged `feature/TASK-122` into the branch and resolved all six conflicts. The merge is committed (abaf104).
- `statements.ts`: `reviewVerdictRows` now takes a set of answerable ids (the run's problems and choices, from the table), plus the merged branch's `existing` and `listed` parameters. Withdrawals and replacements still check against the ids the prompt listed. The round 2 rule that only problem and choice ids are accepted is kept.
- `engine.ts`: `recordReviewStatements` uses the merged branch's replacement and withdrawal checks together with the answerable-id set. The imports from both sides are combined.
- `review.ts`: the review instruction keeps the other branch's replace and withdraw text, with "from the list above or from the statements file" added.
- `threads.ts`: `ThreadsContext` keeps both `statementsFile` and `viewerRole`.
- `run-statements.md` and `repoStructure.md`: both sides kept, and the status line now names TASK-122.7 and TASK-122.15.
Verified: `pnpm -r typecheck && pnpm -r test` exits 0 on the merged tree. A search for conflict markers finds none. This includes the new tests from both branches.
Left: The live reopen run (s104) and the overspend (s106) are still open for the verify step and the operator.

Round 4:
Changed: - Narrowed which ids a review verdict can answer in `recordReviewStatements`. A listed thread takes any status. An unlisted id counts only if it is a problem or choice from an earlier round, and not a problem written by verify or factory. For those unlisted ids only `not addressed` or `partly addressed` is stored.
- A `confirmed` on an unlisted closed id is logged and dropped. Same-round problems, verify's and factory's own problems, shoulds, verdicts and notes are also dropped. This keeps the open red problems that start the automatic fix round, and stops `reconcileOwnProblems` re-adding duplicates.
- Added two engine tests (same-round and own-role problems dropped; `confirmed` on a closed unlisted problem dropped while `not addressed` is kept). Updated the accepted-ids paragraph in `run-statements.md`.
Verified: `pnpm -r typecheck && pnpm -r test` run from the repo root exits 0 (saved log). The new engine tests pass. The earlier `typecheck-and-full-test.log` run exited 1 because it ran from `_memory` (wrong directory), and its log was not saved; I reran from the repo root.
Left: s168 (no live closed-problem reopen shown) and s106 (overspend) are operator decisions: accept AC 6 on tests alone, fund another live run with a stronger review model, or split it out. I did not run a live check.

Review: blocked merging. The s167 fix is correct and tested: unlisted ids are accepted only for earlier-round closed threads, only with a reopening status, and never for verify's or factory's own problems. Two yellow gaps remain. The AC8 helper classifyStatementId has no time bound, so it reports rows written after the prompt as file-only. The AC7 read counts have no token estimate. The live reopen of a closed problem (s168) still needs the operator's decision.
<!-- SECTION:FINAL_SUMMARY:END -->
