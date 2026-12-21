---
id: TASK-122.15
title: >-
  Each round should write the run's full statement list to a file that agents
  can read on demand
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:51:06Z'
updated_date: '2026-12-21T07:21:39Z'
labels:
  - engine
  - evidence
  - factory:claimed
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
- [ ] #1 Each round, before its steps start, factory writes a file in the run's evidence folder holding every statement of the run so far, closed and replaced ones included, each with its id, kind, author, round, title, body, status and what it replies to or replaces
- [ ] #2 The verify, review and fix prompts give the file's path, say what it holds, and tell the agent to read it only when the statements listed in the prompt are not enough
- [ ] #3 The review and verify prompts tell the agent to answer a closed problem that a later change has undone with a not addressed verdict on its id, and not to raise it as a new problem
- [ ] #4 Factory accepts a reference to any statement id of the same run, checked against the statements table and never against the file, and still rejects an id that is not in the run
- [ ] #5 The file is plain markdown at an absolute path in the run's evidence folder, readable without any runner-specific tool, and the Claude runner's verify and review agents read it in the live run; the Codex runner has no code in this repo yet, so its read is checked by design only
- [ ] #6 Tests cover the file's content after a problem closes and after one reopens, and a reopen by an id that was not listed in the prompt; a live run in a scratch factoryd shows a reviewer reopening a closed problem by id
- [ ] #7 The task notes record, for the live run, which steps read the file, how many tool calls that took and roughly how many tokens, so the user can judge whether a targeted lookup is needed
- [ ] #8 Statements inspector (TASK-122.16) — For one prompt attempt, distinguish inline statements from those available only through the referenced round file. Show the file reference and check an omitted closed thread by ID. File availability alone is no evidence of a read. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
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
<!-- COMMENTS:END -->
