---
id: TASK-122.3
title: >-
  Later rounds' prompts should list the run's open problems and choices by id,
  plus the operator's statements
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:34Z'
updated_date: '2026-12-14T07:30:37Z'
labels:
  - engine
  - evidence
  - factory:claimed
dependencies:
  - TASK-122.2
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 120000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Each round starts from prose. In run 72 the operator's round 3 send-back replaced the review as the fix input, so the fix agent never saw an open finding and the next review raised it to red; the round 4 reviewer wrote 'The repo has no record of an operator request' about a change the operator had asked for; and 'DoD out of scope' was written out again in all 7 rounds. See 'Threads' and build step 2 in the design. TASK-110 (pointing verify at the previous round's artifacts) is related and separate.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An operator send-back comment is stored as a statement authored by the operator
- [ ] #2 From round 2, the verify, review and fix prompts list the run's open problems and choices with their ids, and the operator's statements
- [ ] #3 The review returns a verdict by id for each open problem or choice from an earlier round: confirmed, partly addressed or not addressed; factory stores them as verdict rows and rejects a verdict that names an id it did not give out
- [ ] #4 A confirmed problem or choice is closed and is not listed in later prompts; a later not-addressed verdict on a closed one reopens it (checked on stored rows, since the review can only name ids listed in its prompt)
- [ ] #5 An open problem or choice appears once on the evidence page in every later round, with the round it was raised in, and the review prompt tells the reviewer not to restate it
- [ ] #6 A fix round the operator starts gives the fix agent the open problems addressed to fix as well as the operator's comment
- [ ] #7 The previous round's review markdown is no longer pasted into the review prompt
- [ ] #8 Approve closes the problems and choices still open and records that the operator approved with them open
- [ ] #9 Tests cover carry-over, closing, reopening and an operator send-back with an open review problem; a live run in a scratch factoryd shows the same
- [ ] #10 A problem that factory or verify writes itself each round (derived problems, check-after-merge problems) is not written again while it still applies, and gets a factory confirmed verdict when a later round no longer produces it
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 84 verification plan

### Implementation plan

## Scope and decisions (record these in run-statements.md, Build decisions, as step 2 is built)

- A "thread" is a problem or choice row. It is open until the latest verdict that replies to it has a closing status. Closing statuses: `confirmed` (review, verify or factory) and `approved while open` (operator, at Approve). `partly addressed` and `not addressed` leave it open or reopen it, because the latest verdict wins. This covers "not addressed on a closed thread reopens it".
- Choices need closing too. Without it, "DoD out of scope" (probably a choice) would be listed in every later prompt. So review verdicts cover open choices as well as problems (`confirmed` on a choice means the choice stands). This is why criteria 3, 4 and 5 are amended.
- Reopening in production: AC3 says factory rejects an id it did not give out, and closed threads are not listed. So a review can only reopen a thread through the statements file of TASK-122.15. In this task, reopening is a rule of `openThreads`, tested on stored rows. Say so in the design note.
- Only a send-back to a run waiting for review (the fix round) is stored as an operator statement. A plan send-back stays a decision plus a plan revision, because round 1 plan feedback is stale once the plan is revised.
- Problems that factory and verify write themselves each round (the evidence step's derived problems, verify's check-after-merge problems) are re-derived every round. They follow the design's rule: one still true stays open with no new row, one no longer produced gets a factory `confirmed` verdict. Without this they would be listed forever or listed twice.
- The fix agent's own "addressed or declined" verdicts are not part of this task (not in the acceptance criteria).

## Steps, in order

1. **Constants** (`engine/constants.ts`): add `STATEMENT_AUTHOR.operator = "operator"`; `THREAD_STATUS` = confirmed, `partly addressed`, `not addressed`, `approved while open`; `CLOSING_THREAD_STATUSES`; a cap for how much of a body a prompt shows (`THREAD_BODY_MAX_CHARS`). No magic strings at call sites.

2. **New `engine/threads.ts`** (pure, with `threads.test.ts`):
   - `openThreads(statements, {raisedBefore, throughRound})` returns the problems and choices raised in rounds below `raisedBefore` whose latest verdict (a verdict row whose `replyTo` has the ref, status in `THREAD_STATUS`, round at most `throughRound`, in ref order) is not closing. The page and prompt callers pass the current round; Approve passes no limit.
   - `operatorStatements(statements)` returns the rows of kind `note` by author `operator`.
   - `threadsPromptSection(...)` renders the text for a prompt: each open thread as id, round raised, severity, `next` (to fix, to verify, and so on), title and body (capped), then the operator's statements by round. Returns an empty string when there is nothing to list, so a round 1 prompt or a run with no statement rows is unchanged.
   - `problemIdentity(...)` for the factory and verify problems (title plus requirements or check name).

3. **Operator statement** (`engine.ts`, `sendBack`, awaiting-human branch): after `startRound` inside the same transaction, `store.addStatements(runId, null, newRound, [{kind: note, title: "Operator send-back, round N", body: text, author: operator, next: null, data: {source: "send-back"}}])`. The comment on the task and the `send_back` decision stay. Rows with no step are always listed by `listStatements`, so no store change is needed. `pageFromStatements` and `effectiveStatuses` ignore role `operator`; check this with a test.

4. **Review output** (`engine/review.ts`):
   - Add `threadVerdicts` to `reviewReportSchema`: a list of `{id, status (enum of the three review statuses), note}`, default `[]` so stored reports still parse.
   - Remove `previousReview`, `PREVIOUS_REVIEW_INSTRUCTION` and the "Previous review" section from `buildReviewPrompt`. Remove `RunEngine.previousReview`.
   - Add an input for the open-thread section. Its instruction says: give one verdict by id for each listed problem or choice, do not restate a listed problem in `problems` or in the `review` markdown, a choice marked confirmed means it stands, and `blocking` stays true while a listed problem is not addressed.
   - Change `REVIEW_REPORT_INSTRUCTION` so the `review` markdown repeats only this round's new problems.
   - `reviewRows` takes the set of ids it gave out and returns verdict rows (kind `verdict`, `replyTo [ref]`, status, body note, title "Reply to sN: status") plus a list of rejected ids. The engine logs each rejected id and stores nothing for it. Valid ones are kept, per the design's "check each statement separately".

5. **Engine wiring** (`engine.ts`):
   - A private `threadsFor(runId, round)` reads `listStatements(runId)` and returns the open threads (raised before this round) and the operator statements. It returns nothing for a run with no should rows.
   - Pass it into `buildVerifyPrompt` (`prompt.ts`; verify only reads it and is told not to restate listed items), `buildReviewPrompt` and `buildFixPrompt` (`fix.ts`). The fix prompt marks threads whose `next` is `fix` as "Open problems to fix" and lists the rest as "Also open". For source `human` it leaves out the operator statement of the current round, because that text is already under the comment heading.
   - In `recordReviewStatements`, compute the ids given out with the same function, and pass them to `reviewRows`.

6. **Own problems** (`statements.ts`, `engine.ts`): a helper `reconcileOwnProblems(openEarlier, newRows, author)` drops a new problem row whose identity matches an open earlier problem of the same role (factory, or verify's check-after-merge ones), and returns factory `confirmed` verdict rows for the open earlier ones that were not reproduced. Use it in `recordVerifyStatements` (verify's later problems) and where the evidence step calls `factoryRows`, in the same transaction as today.

7. **Evidence page** (`evidence-from-rows.ts`, `evidence-page.ts`, `evidence.ts`): `pageFromStatements` also gets `openThreads(statements, {raisedBefore: round, throughRound: round})` and adds them as carried-over problems and decisions. Add `raisedInRound?` to `PageProblem` and `PageDecision`. Carried problems are appended after `mergeProblems` and not folded into this round's review problems, so each one appears once. They count in the scorecard cell, severity ordering and "Agent decisions". The renderer adds "(raised in round N)" after the id tokens, keeping "dot, bold title, ids" intact for the web layout's marker test. The earlier-round bundles use the same function with their own round. Update the run 37 fixture comparison in `evidence-from-rows.test.ts`: the rows page and report page must still match when no earlier thread is open. Where round 1 problems stay open in round 2, add review verdict rows to that fixture or assert the carried block separately.

8. **Approve** (`approveRun` transaction): `openThreads(listStatements(runId), no limit)`; for each thread add an operator verdict (status `approved while open`, `replyTo [ref]`, title "Approved with this still open", round = the run's round, no step) in the same transaction as the `approve` decision. A merge refusal that returns to awaiting-human keeps those threads closed; note this in the design.

9. **Prompt text for verify** (`prompt.ts`): add the section and a line telling verify not to restate listed items. Leave `VERIFY_REPORT_INSTRUCTION` otherwise alone.

10. **Tests** (vitest, fake runner as in `engine.test.ts`):
    - `threads.test.ts`: carry-over (raised round 1, listed in round 2), closing by `confirmed`, partly or not addressed stays open, a later `not addressed` reopens a closed thread, a choice, the operator listing, the prompt section's text and cap, an empty result.
    - `review.test.ts`: the prompt contains no previous review markdown; the verdict schema parses; `reviewRows` stores a verdict by id and rejects an unlisted id while keeping the valid ones.
    - `prompt.test.ts` and `fix.test.ts`: the verify and fix sections.
    - `engine.test.ts`: round 1 review raises a red problem; `sendBack` stores an operator note row; the round 2 fix prompt contains both the problem id and the operator's comment (this reproduces run 72 round 3); the round 2 review prompt lists the problem and the operator statement and has no previous-review section; the review's `confirmed` verdict closes it and the round 3 prompt omits it; the evidence page of round 2 shows the problem once with "raised in round 1"; Approve with an open problem writes `approved while open` and ends with no open threads.
    - `statements.test.ts`: `reconcileOwnProblems`.

11. **Docs**: `_memory/basicTruths/systemArchitecture.md` (the statements bullet says "the prompts still use the step outputs"; the fix loop paragraph says review "also gets the previous round's review"; the send-back paragraph needs the operator row; Approve needs the closing rows), `_memory/basicTruths/repoStructure.md` (add `engine/threads.ts` and its test to the engine list), `_memory/knowledgeBase/designs/run-statements.md` (mark build step 2 built, and add the decisions above to Build decisions, including the rejected alternatives: matching problems by wording, listing only problems, rejecting no ids).

12. Run `pnpm -r typecheck`, the narrow vitest files, then `pnpm -r test` once at the end and paste the summary line into the task notes.

### Verification plan

### Scenarios

1. **Operator send-back with an open review problem (the run 72 round 3 case).**
   Spec: the fix agent sees both the open review problem and the operator's comment, and the operator's comment is stored as an operator statement.
   Steps: (1) a run finishes round 1 with a red review problem; (2) the operator sends the run back with a comment; (3) a statement row with author `operator`, kind `note` exists in round 2; (4) the round 2 fix prompt lists the problem by id with its body and shows the comment once under the comment heading.
2. **Round 2 review answers earlier problems.**
   Spec: the review prompt lists open problems, choices and operator statements by id, has no previous-review text, and the review answers by id.
   Steps: (1) build the round 2 review prompt; (2) it has the thread section and the operator statement; (3) the review returns verdicts, one confirmed and one not addressed; (4) factory stores two verdict rows replying to those ids; (5) a verdict naming an unlisted id is dropped and logged and the other rows are kept.
3. **Closing.**
   Spec: a confirmed thread is not listed in the round 3 prompts, and a still-open one is listed again.
   Steps: (1) round 2 review confirms the problem and leaves a choice not addressed; (2) the round 3 verify, review and fix prompts omit the problem and list the choice.
4. **Reopening.**
   Spec: a later not-addressed verdict on a closed thread reopens it.
   Steps: (1) insert a confirmed and then a not addressed verdict row for one problem; (2) `openThreads` lists it again.
5. **Evidence page in a later round.**
   Spec: an open problem or choice from round 1 appears once on the round 2 and round 3 pages, with its round, and the review prompt says not to restate it.
   Steps: (1) render the page of round 2; (2) the problem shows once with its id and "raised in round 1"; (3) the scorecard cell counts it; (4) a duplicate raised again by the reviewer is the reviewer's own row and shows separately (known limit, not merged).
6. **Own problems of factory and verify.**
   Spec: a problem that is still true is not written again; one that stops being produced is closed by factory.
   Steps: (1) round 1 produces "AC 3 is not met"; (2) round 2 still produces it: no new row, still listed once; (3) round 3 no longer produces it: a factory `confirmed` verdict is written and it leaves the lists.
7. **Approve with open threads.**
   Spec: Approve closes what is open and records it.
   Steps: (1) the run is awaiting-human with one open problem and one open choice; (2) Approve; (3) two operator verdict rows with `approved while open` exist; (4) no thread is open; the merge continues as before.
8. **Empty cases.** Round 1 prompts, and a run that began before the statements table, have no thread section and are unchanged. A round 2 with nothing open adds no section. A plan send-back writes no operator statement.

### Live check (scratch factoryd, skill `verify-factory`)

Launch with `scripts/launch.sh`, run `doctor.sh`, then seed a task with `scripts/seed-agent-task.sh plain`, edited so one criterion cannot be shown in the scratch repo (the reviewer then raises an unobserved or incomplete problem on Haiku). Approve the plan with `factory approve <run>` (CLI, scratch `FACTORY_HOME`). When round 1 reaches awaiting-human, read the stored rows with `sqlite3 -readonly <home>/state.db "select ref, kind, round, author, next, status, title from statements where run_id=N"` and the API `drive.py api /api/runs/N`. Send back through the web task page (the `Send back` box in `ReviewActions`) and capture before and after shots with `drive.py snap ... --focus` on the Run and Evidence regions. Wait for round 2 to reach awaiting-human. Show: the operator row; the round 2 fix and review prompts from the step transcripts (`transcriptPath` in the run API; grep for the problem id and the comment); the verdict rows with the reviewer's status; the round 2 `evidence.md` through `drive.py api /api/runs/N/evidence`, showing the problem once with its round. Then click Approve and show the `approved while open` rows and the merge. Run `cleanup.sh` and confirm port 4747 is untouched.

If Haiku raises no problem in round 1, send back anyway, report that, and rely on the engine tests with the fake runner for the open-problem path. Do not weaken the check silently.

Cost: about $0.22 for round 1, plus about $0.3 to $0.5 for the send-back round and the review, so about $0.6 to $0.9 in total. The scratch cap `perRunUsd` 0.5 may block the run in round 2; if so use `factory resume <task> --budget 0.5` (a CLI call, no extra agent run). The total stays under the $2 allowance. One run only.

### Nearby features to re-check

The existing round, send-back, fix-loop and Approve tests; the evidence page tests, especially the run 37 fixture comparison (`evidence-from-rows.test.ts`); the web evidence rewrite (`packages/web` tests that match the "dot then bold" problem line); `effective-status.test.ts` and the Approve tick; runs with no statement rows still using the report-based page; the plan send-back path.

### Expected methods

1. (operator send-back stored as an operator statement) test, plus observed in the live run (sqlite row).
2. (verify, review and fix prompts list open problems, choices and operator statements from round 2) test on prompt builders and the engine, plus observed in the live run through the step transcripts.
3. (amended: verdict by id for each open problem or choice; stored; unknown id rejected) test; observed for the stored verdict rows in the live run.
4. (amended: confirmed closes and drops from later prompts; not addressed reopens) test.
5. (amended: appears once on the page with its round; review told not to restate) test on the page render; read for the prompt wording; observed in the live run's `evidence.md`.
6. (fix round the operator starts gets open problems addressed to fix plus the comment) test, plus observed in the live run's fix transcript.
7. (previous review markdown no longer pasted) test (no "Previous review" text in the prompt) and read (`previousReview` removed from the engine).
8. (Approve closes and records) test, plus observed in the live run (rows after Approve).
9. (tests cover carry-over, closing, reopening, send-back with an open problem; live run shows the same) test for the first half, observed for the live run.
10. (new: factory's and verify's own problems do not pile up) test on `reconcileOwnProblems` and the engine.
DoD 1. (basicTruths reviewed) read: diff of `systemArchitecture.md` and `repoStructure.md`.
DoD 2. (design reconciled) read: diff of `run-statements.md` showing build step 2 built and the new decisions.
DoD 3. (narrow tests, then full run) test: the vitest output for the files named above and the `pnpm -r test` summary line pasted in the notes.

<!-- factory:end run 84 plan -->
<!-- SECTION:PLAN:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T06:22:08Z

---

executor: factory
run: 84
plan: waiting for approval

---

author: factory
created: 2026-12-14T07:30:35Z

---

executor: factory
run: 84
plan: approved by web
acceptance criteria proposed to add:
- A problem that factory or verify writes itself each round (derived problems, check-after-merge problems) is not written again while it still applies, and gets a factory confirmed verdict when a later round no longer produces it
acceptance criteria proposed to amend:
- 3. The review returns a verdict by id for each open problem from an earlier round: confirmed, partly addressed or not addressed; factory stores them as verdict rows and rejects a verdict that names an id it did not give out -> The review returns a verdict by id for each open problem or choice from an earlier round: confirmed, partly addressed or not addressed; factory stores them as verdict rows and rejects a verdict that names an id it did not give out
- 4. A confirmed problem is closed and is not listed in later prompts; not addressed on a closed problem reopens it -> A confirmed problem or choice is closed and is not listed in later prompts; a later not-addressed verdict on a closed one reopens it (checked on stored rows, since the review can only name ids listed in its prompt)
- 5. An open problem appears once on the evidence page in every later round, with the round it was raised in, and the review prompt tells the reviewer not to restate it -> An open problem or choice appears once on the evidence page in every later round, with the round it was raised in, and the review prompt tells the reviewer not to restate it

---
<!-- COMMENTS:END -->
