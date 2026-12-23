---
id: TASK-121.1
title: >-
  Status pill should say Review blocks, your call when a blocking review reaches
  the operator
status: In Progress
assignee:
  - '@factory'
created_date: '2026-12-12T06:57:03Z'
updated_date: '2026-12-23T08:20:10Z'
labels:
  - web
  - engine
  - daemon
  - factory:fix
dependencies: []
references:
  - _memory/knowledgeBase/requirements/run-history/README.md
documentation:
  - _memory/knowledgeBase/requirements/run-history/mockup.html
  - >-
    _memory/knowledgeBase/requirements/run-history/screenshots/v6-1-review-blocks.png
parent_task_id: TASK-121
ordinal: 114000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Today:** when a review still blocks and factory has no automatic fix round left to start, the run reaches you with the pill "Ready for review", the same as a run with a clean review. TASK-82 run 71 reached you this way after round 4.

**After this:** the pill says "Review blocks, your call" on the board card and on the task page. A run with a clean review still says "Ready for review".

A blocking review reaches you in two ways:

- Factory has used all its automatic fix rounds (`review.maxFixRounds`).
- None of the blocking problems is for the fix agent, so no fix round starts. Usually only you can resolve them.

The pill has a "Review blocks, your call" label (TASK-119), but nothing tells it when to appear. This task records why the review reached you and connects that to the pill. The mockup is the `v6-1-review-blocks.png` screenshot; only its status is part of this task.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When a review still blocks after the last automatic fix round, the pill says "Review blocks, your call" on the board card and on the task page
- [ ] #2 When none of the blocking problems is for the fix agent (for example, only the operator can resolve them), the pill says the same, even if automatic fix rounds are left
- [ ] #3 When the review is clean, the pill still says "Ready for review"
- [ ] #4 After the operator sends the run back and the next review is clean, the pill says "Ready for review"
- [ ] #5 The pill changes on an open page without a reload
- [ ] #6 The evidence shows a screenshot of the pill for each of these: fix rounds used up, only the operator can resolve it, and clean review
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
- [ ] #4 Technical: a restart between the review and the evidence step does not record the event twice
- [ ] #5 Technical: the run API exposes the event, and the run status in the API and the live stream uses it
- [ ] #6 Technical: tests cover both reasons, a limit of 0, a clean review and the restart
- [ ] #7 Technical: systemArchitecture.md, factory-design.md and the docs/ pages that describe the pill cover the new event and status
- [ ] #8 Technical: when a blocking review reaches the operator, the engine records one event naming the round, the review step, the reason (no rounds left, or no blocking problem for the fix agent) and the fix round limit, and starts no round
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 125 verification plan

### Implementation plan

Findings. `startAutomaticFixRound` (engine.ts, called right after `review()` in `runRound`) returns silently when `automaticFixRounds >= maxFixRounds`, or when no open red problem has `next === fix`. `computeRunStatus` (core/run-status.ts) already has the `review-blocks` kind and a `fixRoundLimitReached` option that nothing supplies. The daemon (`api-routes.ts` `summarizeRun`, `events.ts` `changeData`) calls `computeRunStatus(store, run)` with no options, and the web `StatusPill` already renders the kind from `run.status` (`TaskCard.tsx`, `TaskParts.tsx`), so the web needs no change. The run flips to awaiting-human after the evidence step, so an event written at review time is already stored when the run-change message computes the status. The review stage re-runs `startAutomaticFixRound` on a restart (it is "recomputed from stored state"), so the recording needs its own guard.

Steps, in order:

1. `core/src/engine/constants.ts`: add `ENGINE_EVENT.reviewBlocks: "run.reviewBlocks"` with a doc comment (payload: runId, round, step, reason, maxFixRounds). Add `REVIEW_BLOCK_REASON = { noRoundsLeft: "no-rounds-left", noFixProblem: "no-fix-problem" } as const` and its type.
2. `engine.ts`, `startAutomaticFixRound`: keep the evidence-step and missing-review guards. Then:
   - `blocking = this.reviewBlocks(runId, run.round, review)`. If not blocking, return.
   - If `automaticFixRounds >= maxFixRounds`, call new `recordReviewBlocks(run, review step, noRoundsLeft, maxFixRounds)` and return. This also covers a limit of 0.
   - Legacy report with a `blocking` flag: start the round as today.
   - Otherwise, if no open red problem has `next === fix`, record `noFixProblem` and return. Else start the round as today.
3. `recordReviewBlocks`: find the newest done review step of the round. If an event of that kind already exists for the same runId, round and step id, do nothing. Otherwise `store.appendEvent` with projectId, taskId, kind and the payload `{ runId, round, step, reason, maxFixRounds }`. Do it in one store transaction so a restart cannot write two. Start no round. Update the `startAutomaticFixRound` doc comment.
4. `run-status.ts`: remove the `fixRoundLimitReached` option and its comment. In `awaitingHumanStatus`, after the merge-refused check, look up the newest `reviewBlocks` event of this run with `round === run.round` and the step equal to the round's newest done review step. If found, return `{ kind: reviewBlocks, since }`. Add `reason` to the status only if the web needs it; the task does not ask for it. Keep `RunStatusStore` as is, since it already includes `listEvents`.
5. Daemon: confirm the generic events listing already returns the new event for the run (the run API exposes the event). Add a test only, no new route, unless the event is filtered out somewhere.
6. Tests:
   - `run-status.test.ts`: replace the option test with event-driven cases (event for the current round gives `review-blocks`; an event from an earlier round or a different step gives `ready`; merge-refused still wins; question still wins).
   - `engine.test.ts`: reason `no-rounds-left` with limit 1 after a used round; limit 0; reason `no-fix-problem` with rounds left (problem addressed to the operator); a clean review records nothing; a legacy `blocking: true` report with rounds left starts a round and records nothing; a restart between review and evidence (re-run `startAutomaticFixRound`, or resume) leaves exactly one event; a send-back after the event followed by a clean review gives `ready`. Each recording case also asserts that no `roundStarted` event was added.
   - `live-routes.test.ts`/api tests: run summary and stream `runStatus` give `review-blocks` once the event is stored.
   - Web: `status.test.ts` and `TaskCard.test.tsx` already cover the label. Add a TaskCard case and a live-update case in `lib.test.ts` (a run message changing `ready` to `review-blocks` replaces the status).
7. Docs: `systemArchitecture.md` (the run status section and the `stateLabel` paragraph near line 214, the review and fix round paragraph near line 280, and the event list); `repoStructure.md` only if a file is added (expected: no change, record that); `factory-design.md` (review and fix-round section near lines 410 to 424: the new event and status, and a note that the Needs you strip and Runs table keep their own labels); the verify-factory skill line that says `awaiting-human` shows `Ready for review`, to mention the blocking variant. Task notes get the test summary.
8. Run the narrow tests per package (`pnpm --filter @factory/core test run-status engine`, then daemon and web), then `pnpm -r test` once at the end and paste the summary line.

### Verification plan

### Automated tests
- AC 1 and AC 2: engine tests assert one `run.reviewBlocks` event with reason `no-rounds-left` (limit reached) or `no-fix-problem` (rounds left, only an operator-addressed red problem), and no `roundStarted` event. Status tests assert `review-blocks` from those events.
- AC 3: a clean review records no event and the status is `ready`; the web label test keeps "Ready for your review".
- AC 4: after a send-back (new round) and a clean review, the status is `ready` although the old round's event is still stored.
- AC 5: a web state test shows a run or step message with a new `status` replaces `ready` with `review-blocks` in the runs list and the task's open run; a daemon test checks the stream message carries `review-blocks`. This is also watched live in the scratch app (below).
- DoD 4 and 6: the restart test calls the post-review step twice and finds exactly one event; limit-0 and both-reason tests are named in the engine test file.
- DoD 5: the daemon test checks the event appears in the run's events response and `status` in `/api/runs/<id>` and the stream.
- DoD 8: event payload fields (runId, round, step, reason, maxFixRounds) are asserted exactly.

### Live check in a scratch factoryd (verify-factory skill: `launch.sh`, `seed-agent-task.sh`, `drive.py snap`/`journey`, `cleanup.sh`)
Launch from the checkout, then use real agent runs on the scratch project (Haiku, $0.50 run cap). Expected spend about $0.25 per run, three runs, so about $0.75 and at most $1.5 even if one run must be repeated; this is within the $2 allowance. Cropped screenshots of `.card-run` on the board and the task header Run pill, each with its `-full.png` companion, plus `GET /api/runs/<id>` and the events response:
1. Fix rounds used up: scratch `factory.yml` with `review.maxFixRounds: 0` and a task with an acceptance criterion the agent cannot meet, so the review blocks. Screenshot reads "Review blocks, your call".
2. Only the operator can resolve it: `maxFixRounds` left at 2 and a task whose criterion needs an operator action (for example, a secret or an external account), so the review raises a problem addressed to the operator. Screenshot reads the same; the event shows reason `no-fix-problem` with rounds left. If the reviewer will not produce an operator-addressed problem after two attempts, report that part as not observed live and rely on the engine test; do not fake it in `state.db`.
3. Clean review: the `plain` seed task. Screenshot reads "Ready for your review".
4. For AC 5, keep the board page open while run 1 or 2 moves from evidence to awaiting-human, without reloading, and screenshot the changed pill. Confirm the open page changed with no reload.
5. Check the side effects with `sqlite3 -readonly <home>/state.db "select kind, payload from events where kind='run.reviewBlocks'"`: exactly one row per blocking round.
Clean up with `cleanup.sh` and confirm the user's factoryd on 4747 is untouched.

### Nearby features to re-check
Merge-refused and question statuses still win over review-blocks; the Needs you strip and Runs table still show their old text (documented, not changed); fix-round counting (`automaticFixRounds`) and verify-fix-round blocking are unchanged; send-back and conflict rounds still start; the task notes still report the final blocking review.

### Docs (DoD 1, 2, 7)
Read the diff of `systemArchitecture.md`, `repoStructure.md` (or the note that no file was added), `factory-design.md` and the skill text. There is no `docs/` folder in this checkout, and the report will say so.

### Full run (DoD 3)
`pnpm -r test` once at the end; the summary line goes in the task notes.

### Scenarios

1. Fix rounds used up
   - One-line spec: A review that still blocks with no automatic rounds left shows the blocking pill.
   - Steps:
     1. Launch a scratch factoryd with review.maxFixRounds 0 and seed a task with an unmeetable criterion
     2. Approve the plan and wait for the run to reach awaiting-human
     3. Open the board and screenshot the card pill: it reads Review blocks, your call
     4. Open the task page and screenshot the Run pill: it reads the same
     5. Fetch the run API: status kind is review-blocks and the events list has one run.reviewBlocks event with reason no-rounds-left, the round, the review step and the limit
2. Only the operator can resolve it
   - One-line spec: A blocking review with rounds left but nothing for the fix agent shows the blocking pill and starts no round.
   - Steps:
     1. Use a scratch config with maxFixRounds 2 and a task whose criterion needs an operator action
     2. Wait for awaiting-human and screenshot the card and task page pill: Review blocks, your call
     3. Check the event reason is no-fix-problem with the limit 2 and that no fix round started
3. Clean review
   - One-line spec: A run with a clean review keeps the ready pill.
   - Steps:
     1. Run the plain seed task to awaiting-human
     2. Screenshot card and task page: Ready for your review
     3. Check that no run.reviewBlocks event exists for the run
4. Send back then clean review
   - One-line spec: After a send-back the pill follows the new round's review.
   - Steps:
     1. From a run showing Review blocks, send it back with a comment
     2. While the new round works, the pill shows Working
     3. After a clean review the pill reads Ready for your review although the old event is stored
5. Live update without reload
   - One-line spec: An open page changes its pill when the run reaches the operator.
   - Steps:
     1. Keep the board open without reloading while the run finishes evidence
     2. Screenshot the pill after the run moves to awaiting-human: it shows Review blocks, your call
6. Restart between review and evidence
   - One-line spec: A restart does not record the event twice.
   - Steps:
     1. In an engine test, run the post-review step, then run it again as a restart would
     2. Count run.reviewBlocks events for the run and round: exactly one
7. Edge cases
   - One-line spec: Limit 0, legacy review report and statuses that take precedence.
   - Steps:
     1. Limit 0 with a blocking review records no-rounds-left and starts no round
     2. A legacy report with blocking true and rounds left starts a round and records nothing
     3. A refused merge or an open question still shows its own status even with the event stored

### Expected methods

- AC 1: observed
- AC 2: observed
- AC 3: observed
- AC 4: test
- AC 5: observed
- AC 6: observed
- DoD 1: read
- DoD 2: read
- DoD 3: test
- DoD 4: test
- DoD 5: test
- DoD 6: test
- DoD 7: read
- DoD 8: test

<!-- factory:end run 125 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 80f7d412-10dd-4f9e-ae9e-fe1de472e6a5:
Changed: The engine now records a `run.reviewBlocks` event when a review still blocks and no fix round starts, and the run status reads it. The event's payload is `{runId, round, step, reason, maxFixRounds}`. The reason is `no-rounds-left` (including a limit of 0) or `no-fix-problem` (rounds left, but no open red problem addressed to fix). `recordReviewBlocks` writes it in one store transaction and skips a review step that already has one, so a restart does not repeat it. In core, `constants.ts` gets the event kind and the reason constants. `computeRunStatus` returns `review-blocks` for an awaiting-human run whose current round's newest review step has the event. A question or refused merge still wins. I removed the unused `fixRoundLimitReached` option. The web `RunStatus` type gains an optional `reason`; no other web code changed, since the pill label already existed. Docs: `systemArchitecture.md`, `factory-design.md` and the verify-factory skill text. The commit is 22834d2.

Departure from the plan: the daemon has no run-events route, so the plan's step of checking the event in the run's events response could not be done. I added `reason` to the `review-blocks` status instead, so the run API and the live stream expose it. I did not ask the operator first.
Verified: Typecheck passed with exit code 0. `pnpm -r test` passed with exit code 0: web 440 tests, core 1441 passed and 4 skipped, daemon 322.

Narrow tests I added or changed:
- **Status tests (`run-status.test.ts`):** the event for the current round gives review-blocks; an event from an earlier round or another review step gives ready; a refused merge or open question still wins.
- **Engine tests (`engine.test.ts`):** one test each for no-rounds-left, limit 0, no-fix-problem, a clean review (no event), a legacy blocking flag with rounds left (starts a round, no event), and a send-back followed by a clean review (back to ready). I assert the exact payloads and that no round starts.
- **Restart:** it calls `recordReviewBlocks` twice and finds one event. It does not re-run the full review stage, so the evidence-step guard is untested there.
- **Daemon:** the run detail and run list return review-blocks with its reason, and the live stream's run message carries it.
- **Web:** a live-update test (`lib.test.ts`) and a TaskCard test showing "Review blocks, your call".

I did not verify the checks marked observed in the plan, which need a scratch factoryd with real agent runs. These are the screenshots of the three pills (fix rounds used up, only the operator can resolve it, clean review), the live pill change without a reload, and the sqlite check of the event rows. I left them to the verify step, as the task said to. The checkout has no `docs/` folder, and `repoStructure.md` needed no change because no file was added.
Left: The live scratch-factoryd check and its screenshots (the three pills plus the live update) are not done, so acceptance criteria 1, 2, 3, 5 and 6 are not observed live. Runs that reached the operator before this change still show "Ready for your review".
Evidence: typecheck.log: `pnpm -r exec tsc --noEmit`, exit code 0.
full-tests.log: `pnpm -r test` across all packages, exit code 0, with the pass counts above.

Review of run 125 by opus: blocks merging
The engine change, the run status and the stream wiring look correct and are well covered by tests, including both reasons, a limit of 0, a clean review and a send-back followed by a clean review. Acceptance criterion 6 is unmet because no live screenshot of "Review blocks, your call" exists, so the operator has to accept test-only evidence or fund another attempt. The run API exposes only status.reason rather than the event itself, and the restart test calls the private helper twice instead of restarting the engine.

Evidence for run 125: 17 pass, 1 fail
Failing: AC 6
The review blocks merging and no automatic fix round was started: automatic fix rounds are turned off (review.maxFixRounds is 0), or no open red problem is addressed to fix.
Final review:
## 1. Gaps against the acceptance criteria and definition of done

**The blocking pill was never seen live, so AC 6 is unmet and AC 1 and AC 2 were not observed (red, operator).** Only the clean-review case has screenshots. The Haiku reviewer never raised a red problem in four runs. The plan expected AC 1 to be observed and let only AC 2 fall back to tests, so I disagree with verify's "qualified pass" for AC 1. When I read the code it looks right: `status.ts` maps `review-blocks` to "Review blocks, your call", the task page uses the same `StatusPill`, and `events.ts` recomputes status on every run and step change. Whether to accept test-only evidence or pay for another attempt is the operator's call.

**The run API returns only `status.reason`, not the event (yellow, fix).** DoD 5 says the run API exposes the event, and the plan expected to fetch a run's events and find `run.reviewBlocks`. No such route exists. `api-routes.ts` has no events field on the run detail, and `/api/events` is the SSE stream, which sends only ids. The round, review step and `maxFixRounds` from DoD 8 stay in state.db. Verify noticed the events route was missing and still passed DoD 5. I think that is too generous.

**The restart test is weak (yellow, fix).** It reaches the private `recordReviewBlocks` and calls it twice. That tests the dedupe helper only, not `startAutomaticFixRound` running again after a restart. The real path looks safe when I read it, but the test would not catch a regression in the caller.

## 2. Project rules (CLAUDE.md; no AGENTS.md exists, and there is no docs/ folder)

- DesignsAreTheRecord: met. The decision is in factory-design.md and no Backlog decision record was added. The design note does not list rejected alternatives (for example, a column on the run, or recomputing the status from the review), but that is minor.
- NoMagicValues: met in production code (`ENGINE_EVENT.reviewBlocks`, `REVIEW_BLOCK_REASON`). Tests use string literals, which is fine.
- NoSideEffects: the deleted `RunStatusOptions` comment described the placeholder this task replaces, so deleting it is correct.

## 3. Changes the task did not ask for

- `.claude/skills/verify-factory/SKILL.md` text about the pill labels: harmless, keep it.
- Removing `computeRunStatus`'s `options` parameter: needed, since no caller passed it.
- The test helper `status` in run-status.test lost its options argument: harmless.

## 4. What the verification plan missed

- Runs that already sat in awaiting-human with a blocking review before the upgrade have no event, so they keep "Ready for your review" (green, information only).
- The plan's "events response" check assumed a route that does not exist.
- The plan had no check for a red problem addressed to `later` or `nobody`. Those also give `no-fix-problem` and the blocking pill. That is consistent with `reviewBlocks()`, and I list it as a decision.

## 5. Bugs and test quality

I found no functional bug. The early return in `startAutomaticFixRound` once an evidence step exists, the dedupe by run, round and review step id, and the round-scoped status lookup together handle send-back (AC 4) and restarts. The legacy `blocking` flag keeps its old behavior. Precedence (question, then refused merge, then review-blocks) is tested. Two minor points:

- The review-step lookup and the event matching are duplicated between `engine.ts` and `run-status.ts` (green). If one copy changes, the dedupe and the status could disagree.
- The TaskCard test checks the label only on the card. Nothing renders the task page header with this status.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-121.1?run=125
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-22T22:04:30Z

---

executor: factory
run: 116
plan: waiting for approval

---

author: factory
created: 2026-12-23T03:00:00Z

---

executor: factory
run: 116
plan: aborted by web

---

author: factory
created: 2026-12-23T04:14:32Z

---

executor: factory
run: 125
plan: waiting for approval

---

author: factory
created: 2026-12-23T05:28:34Z

---

executor: factory
run: 125
plan: approved by web

---

author: factory
created: 2026-12-23T05:30:22Z

---

executor: factory fcbf0fa-dirty
run: 125
starting: implement

---

author: factory
created: 2026-12-23T07:08:01Z

---

executor: factory
run: 125
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-23T08:09:52Z

---

executor: factory
run: 125
resumed by: web
from step: verify
limits: 30 minutes

---

author: factory
created: 2026-12-23T08:20:08Z

---

executor: factory
run: 125
sent back by: web
fix round: 2
comment: 🔴 The evidence has no screenshot of the blocking pill, so acceptance criterion 6 is unmet and acceptance criteria 1 and 2 were never seen in the browser s84 s94 s95 s98 · AC 6 (screenshots for fix rounds used up, operator-only and clean review), AC 1 (pill after the last fix round), AC 2 (pill when no problem is for the fix agent)

Expected: Live screenshots of the board card and the task page Run pill reading "Review blocks, your call" for the case where fix rounds are used up and the operator-only case, plus the clean case. The plan expected AC 1 to be observed and allowed only AC 2 to fall back to tests.
Actual: Only the clean-review case has screenshots (live/run1-clean-*.png). Across four Haiku runs the reviewer never raised a red problem, so the blocking pill was never rendered in a real browser. AC 1 and AC 2 rest on engine tests, a TaskCard unit test and the fact that the task page reuses the StatusPill component. Passed, limited: Not observed in the live app: no scratch run produced a blocking review (see write-up). Proven by engine, status, daemon and web tests only.. Passed, limited: Not observed in the live app: the Haiku reviewer never raised a red problem in 4 scratch runs, so the operator-addressed case was not reached live.. Four scratch runs (maxFixRounds 0; tasks with unmeetable criteria, a mandated credential commit, a mandated eval script) never gave a red review problem: the Haiku reviewer raised only a yellow operator problem (run 3) or a green choice (run 4); run 2 and run 5 blocked at verify. Per the plan I stopped after the attempts and did not fake state.db. Cost about $1.4 of the $2 allowance.

can we not create a test fixture in the appropriate state to be used for verifying these kinds of edge cases?

---
<!-- COMMENTS:END -->
