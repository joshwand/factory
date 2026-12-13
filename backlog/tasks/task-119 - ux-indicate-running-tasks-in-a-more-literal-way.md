---
id: TASK-119
title: 'ux: indicate running tasks in a more literal way'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T05:43:00Z'
updated_date: '2026-12-13T22:03:14Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
spinner and/or a run state pill. the current visual treatment is too subtle.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 76 verification plan

### Implementation plan

## What changes and why

Version 1 added a spinner to the old chip. This version replaces that with the shared run status the operator described: core computes one status of 10 kinds per run, the API returns it as `status`, and the board card and the task page show the same pill from it. The task has no acceptance criteria or definition of done items, so the operator's 5-point spec in the plan comment is the requirement. In this plan "item N" means point N of that spec: item 1 is the status kinds and how the run state picks one, item 2 is the fields each kind carries, item 3 is the API and web table, item 4 is the pill look and labels, item 5 is where the pill is used.

The mockup at `spikes/run-timeline-mockup` is not committed and is not in this worktree. I could not read it. The implementer should open it from the main checkout if that path is readable and copy its CSS and markup for the pill. If it is not readable, the spec below is enough. Ask the operator for the files rather than guess the look.

### 1. Core: compute the status (packages/core/src/engine/run-status.ts, new; export from engine/index.ts)

1. Define `RUN_STATUS_KIND` as a constant object with the 10 kinds: queued, working, awaiting-plan, question, merge-refused, review-blocks, ready, blocked, aborted, merged. Add a `RunStatus` discriminated union on `kind`. Each variant carries only the fields from item 2 of the spec:
   - working: `role` (running step role), `step` (step number, the step ordinal), `startedAt`.
   - awaiting-plan, ready, review-blocks: `since`.
   - question: `role` (asking step's role), `askedAt`.
   - merge-refused: `reason`, `since`.
   - blocked: `step` (the blocked step's role), `at`.
   - aborted: `actor`, `fromState`.
   - merged: `mergedAt`.
   - queued: no fields.
2. Add `RUN_STATE_KIND`, a table from run state to kind, with the working states from the spec (claimed, worktree, prepare, plan, implement, fix, sync, verify, review, evidence, merging). Put it next to RUN_STATE in constants.ts. done maps to merged, and aborted, blocked, queued and awaiting-plan map to themselves.
3. Add `computeRunStatus(store, run, options?)`. It takes the store pieces it reads (`listSteps`, `openQuestions`/`replyableQuestions`, `listEvents`, `listDecisions`, `latestStepOutput`). It splits awaiting-human in the order the spec gives:
   1. `replyableQuestions(store, run)` non-empty gives question. Use the existing rule in open-questions.ts so it matches the `openQuestion` flag. `askedAt` is the question's `askedAt`; `role` is the asked step's role.
   2. The latest merge step in the current round has output `status: "refused"` gives merge-refused with `reason` (MergeRefusal.reason) and `since`. Read the step with role `merge` and `round === run.round` (the merge step is saved as done even when it refuses, see engine.ts `merge`). A merge step older than a later send-back round must not count.
   3. A blocking last review with fix rounds used up gives review-blocks. The engine event for "fix round limit reached" does not exist yet. The function takes an optional `fixRoundLimitReached` input that nothing supplies today, so this branch never fires and the result is ready. Add a short comment naming the follow-up task. Add a test that supplies the input true to prove the branch works, so the follow-up only has to supply the input.
   4. Anything else gives ready.
4. Fields come from stored data, with no new columns:
   - Wait start (`since`): the `at` of the newest `run.stateChanged` event whose payload has this run and `to` equal to the current state. Reuse the event filter that `humanWaitMs` uses in human-wait.ts; factor out a small shared helper rather than copying it.
   - working: the latest step in state `running`, else the latest step (claimed and restart gaps can leave none running). Use its role, ordinal and `startedAt`.
   - blocked: the step name from the newest `run.blocked` event payload for the run (the same lookup engine.ts line 2093 does) and that event's `at`.
   - aborted: the `from` of the newest stateChanged event with `to` aborted gives `fromState`. The actor is only stored inside the abort decision's comment text (`abortDecisionComment`, "aborted by X"). Add one exported parser or a shared prefix constant next to `abortDecisionComment` in constants.ts and a test that pins both together, so the two cannot drift. If the operator prefers a real column for the actor instead, that is a larger store change; ask before doing it.
   - merged: the `at` of the `run.merged` event (ENGINE_EVENT.merged), falling back to `run.updatedAt`.
5. Unit tests in run-status.test.ts using the real in-memory store the other engine tests use. Cover every state to kind mapping, each field of each kind, the 4-step awaiting-human split including order (a question wins over a merge refusal), a merge refusal from an earlier round being ignored, and review-blocks never produced without the input.

### 2. Daemon: return `status` (packages/daemon/src/http/api-routes.ts)

1. Add `status: RunStatus` to the `RunSummary` interface and to `summarizeRun`. The run detail route already spreads `summarizeRun`, so `status` appears on both the summaries (task list `openRun`, project runs, `/api/runs`) and the run detail. Add a route test for both.
2. The live stream carries no status. The `run` message (daemon http/events.ts) has only state and outcome, and the web `applyRunMessage` patches only those, so a status computed once would go stale when a run moves from working to ready. Decision (confirm with the operator in review): add `status` to the run message by computing it in the events publisher, and have `applyRunMessage` copy it onto the run summary. If the publisher cannot reach the store cheaply, fall back to refetching the project tasks and runs on every `run` message, as `useFactoryData` already does for awaiting-human. Pick the first unless it proves awkward. The `step` message also changes `working.role`/`step`; refresh `status` from it the same way, or the working detail would show a stale step. Update events.ts types, web `RunMessage` and `StepMessage`, and the live-routes test.

### 3. Web: one table, no wording logic in components

1. In packages/web/src/lib/types.ts add the `RunStatus` types (mirrored from core's JSON shape, as the other web types are) and `status?: RunStatus` on `RunSummary` (optional, for a daemon that predates it).
2. New packages/web/src/lib/status.ts with one constant table `STATUS_PRESENTATION: Record<kind, { label, tone }>`:
   - queued: Queued, grey
   - working: Working, teal
   - awaiting-plan: Plan ready for you, orange
   - question: Question for you, orange
   - merge-refused: Merge refused, orange
   - review-blocks: Review blocks, your call, orange
   - ready: Ready for your review, orange
   - blocked: Blocked, red
   - aborted: Aborted, grey
   - merged: Merged, green

   The tone is a string such as `status-teal`, used as the CSS class. A second constant table maps each kind to its detail template (a function from the status fields to the detail text, for example working: "implement #3 · 2m 14s"). Components call `statusDetail(status, now)` and never build text themselves. Formatting reuses `formatDuration` and `formatTime` from lib/format.ts.
3. New component `StatusPill` (components/StatusPill.tsx), props `{ status, now }`. It renders a filled rounded `<span class="status-pill status-<tone>">` with the label, a middle dot, then the detail. For `working` the dot is replaced by a spinning ring (`<span class="status-ring" aria-hidden="true">`). It sets an accessible name equal to the label plus detail so the ARIA snapshot reads it. If `status` is missing (older daemon), render nothing and let the caller fall back to the existing chip.
4. Elapsed time must tick. Take `now` as a prop from a shared one-second clock for the working kind only. TaskPage already has a `now`; for the board card add a small `useNow(intervalMs)` hook in lib (constant for the interval) and use it only when `status.kind === "working"`, so idle boards have no timer.
5. Use the pill:
   - TaskCard.tsx: replace the state chip in `.card-run` with `StatusPill`. Keep `step:`, run number, target branch and cost. Remove the now-redundant `step: <role>` span when the status is working (the pill already shows the role); keep it otherwise.
   - TaskPage.tsx run header (the Run facts block, `RunFacts` in TaskParts.tsx): replace the State chip with `StatusPill`.
   - StepTimeline in TaskParts.tsx: a step in state `running` gets a small spinner chip with its elapsed time (`stepDurationMs(step, now)`, already supported) in the State cell next to the text; add the constant for the running step state. Other rows are unchanged.
6. Leave NeedsYou.tsx, the Runs view and the RunsList table text as they are. The operator named only the board card, the task page run header and the running step row. Keep `runChipClass` and `stateLabel` because those places still use them. Note that card tints from `card-active` and `card-needs-you` can stay as they are.
7. CSS in packages/web/src/styles.css: `.status-pill` (filled, rounded, bold), tone classes (teal, orange, red, green, grey) using the existing colour variables (`--active-border`, `--active-bg` and the needs-you, done and muted equivalents already defined), `.status-ring` with a `spin` keyframe, and `@media (prefers-reduced-motion: reduce)` that keeps the ring spinning but slower (about 3s per turn), as the spec says, rather than stopping it. A small `.step-spinner-chip` for the running step row.

### 4. Tests (web and daemon)

1. lib: a test that every `RUN_STATUS_KIND` has a table entry (so a new kind fails the build), labels and tones match the spec text exactly, and detail templates render each kind.
2. StatusPill test (renderToString style used by the other component tests): label, tone class, middle dot, detail, ring present only for working, `aria-hidden` on the ring, nothing rendered with no status.
3. TaskCard.test.tsx and the other tests that build runs through `lib/fixtures.ts`: add a default `status` to the `run()` fixture builder and assert the pill on the card for working, ready, queued and blocked. Keep the existing chip-text assertions that still apply.
4. StepTimeline test: a running step shows the spinner chip and elapsed time; done and failed steps do not.
5. state.ts tests: `applyRunMessage` and `applyStepMessage` update `status` as decided in step 2.
6. Run `export PATH="$HOME/.asdf/shims:$PATH"; pnpm -r build`, then each package's tests, lint and typecheck. Existing tests that compare whole `RunSummary` objects (server.test.ts, api tests) need `status` added.

### Order of work

Core status and tests first (build core), then daemon route and live messages, then web types and table, then the component and CSS changes, then tests and the full build. Each step compiles and passes on its own.

### Open points for the operator

1. The mockup was not readable from this worktree, so the visual details come from your text.
2. Live updates: the plan puts `status` on the run and step stream messages. The fallback is refetching on each message.
3. The abort actor is read from the stored decision comment through one shared helper; say so if you want a real column instead.
4. review-blocks shows ready until the separate task adds the engine event; the branch is built and tested but not reachable.
5. Not done here: the Runs view and Needs you strip keep their old chips.

### Verification plan

The task lists no numbered acceptance criteria and no definition of done items. The criteria below are the operator's 5 spec points from the plan comment, named "spec item 1" to "spec item 5" (item 1 the status kinds and how the run state picks one, item 2 the fields per kind, item 3 the API and the web label table, item 4 the pill look and labels, item 5 where the pill is used). The existing guidance in the task description (a spinner or pill that is clearly visible for running tasks) is covered by spec items 4 and 5.

### Scenarios

1. Board, working run: a task whose run is working shows the teal pill with a spinning ring and live elapsed time on its card.
   1. Run `S=.claude/skills/verify-factory/scripts; $S/launch.sh` then `$S/doctor.sh` (skill: verify-factory).
   2. Run `$S/seed-agent-task.sh plain` (about $0.22 of agent spend, capped at $0.50 by the scratch project). The run starts at "Plan ready for you".
   3. Approve the plan with `factory approve <run-id>` using the scratch home (command in the skill's Plan approval section). The run enters implement.
   4. `$S/drive.py snap / board-working --focus "li.card"` and check the card shows "Working · implement ..." with the ring. Save the cropped PNG, the `-full.png` and the ARIA snapshot.
   5. Take a second snap about 5 s later and compare the elapsed text, and read `getComputedStyle(ring).animationName` through a short script built on the drive.py helpers, to show the ring spins and the time ticks.
2. Board, state change: the card pill changes without a reload when the run stops working.
   1. Keep the same page open (a Playwright script using `Page` and `with_browser` from drive.py) while the run goes to awaiting-human.
   2. Check the pill changes to the orange "Ready for your review · waiting ..." with no ring and no page reload; snap before and after. This proves the live message path updates `status`.
3. Board, each other kind:
   - queued: seed two agent tasks with one engine slot if the scratch config allows it; otherwise rely on the unit and route tests and say so.
   - awaiting-plan: the run before approval in scenario 1 shows the orange "Plan ready for you".
   - blocked: `$S/seed-agent-task.sh blocked` (free), then `$S/drive.py journey blocked-run`; the card shows the red "Blocked · <step>".
   - merged: approve the plan-to-review run with `factory approve` and check the green "Merged · <time>" on the card and the task page (the merge needs no extra spend beyond scenario 1).
   - aborted: abort a run with the Abort button or `POST /api/runs/<id>/abort`; the grey "Aborted · <actor> ..." shows on the task page.
4. Task page run header and step rows: the same status shows in the Run header, and a running step has a spinner chip.
   1. `$S/drive.py snap /p/vf-demo/t/<TASK-ID> task-working --focus ".task-facts" --focus ".step-timeline"` while the run works.
   2. Check the header pill equals the board card pill (same kind, label, tone), and the running step row has the small spinner chip with elapsed time. Done steps have no chip.
5. Question for you: the question kind appears for an agent question.
   1. `$S/seed-agent-task.sh question` (about $0.2) and `$S/drive.py journey agent-question`.
   2. Check the card and task page show the orange "Question for you · <role> ...", and after the reply it goes back to Working.
6. API: `$S/drive.py api /api/runs`, `/api/runs/<id>` and `/api/projects/vf-demo/tasks` return `status` with the right kind and only that kind's fields, for a working, a ready, a blocked and a merged run.
7. Reduced motion: run a Playwright script with `reduced_motion="reduce"` while a run works; the ring still shows and the computed `animation-duration` is longer than the normal one.
8. Review-blocks and merge-refused edge cases: review-blocks cannot be reached live because the engine event does not exist yet, so a ready run shows "Ready for your review" (checked by unit test). Merge-refused is exercised by a core test with a refused merge step and, if a refusal can be provoked in the scratch repo without writing to the database (for example by leaving an uncommitted file in the main checkout so the merge step refuses), by an approve in the live app showing "Merge refused · <reason>".
9. Empty case: with only the seed tasks (no runs) the board shows no pill and `drive.py journey board` still passes.

Total live spend: plain run about $0.22 plus question run about $0.2, about $0.45, below the $2 allowance. Everything else is free. Run `$S/cleanup.sh` afterwards and copy screenshots into the task's evidence folder.

### Expected methods

- Spec item 1 (10 kinds and how the run state and the awaiting-human split pick one, review-blocks showing ready for now): test (core run-status.test.ts, every mapping, split order, earlier-round refusal ignored, review-blocks branch only with the input), read (the code shows nothing supplies the input yet), observed (scenarios 1, 2, 3, 5 show working, ready, awaiting-plan, blocked, merged, aborted, question live).
- Spec item 2 (fields per kind and nothing else): test (core tests assert each kind's exact field set; route test asserts the JSON), observed (scenario 6 API responses).
- Spec item 3 (`status` on run summaries and run detail; one constant table, no wording logic in components): test (daemon route tests for the task list, runs list and run detail; web test that every kind has a table entry), observed (scenario 6), read (diff shows components only call the table and `statusDetail`; no label strings in TaskCard, TaskParts or StatusPill).
- Spec item 4 (pill look, tones, labels, ring, slower ring under reduced motion): test (StatusPill render test for labels, tone classes, dot and ring), observed (scenarios 1 to 3 screenshots for tone and look; scenario 7 for reduced motion), read (the CSS diff for the tones and the reduced-motion rule).
- Spec item 5 (pill on board cards and the task page run header; running step row spinner chip with elapsed time): test (TaskCard, RunFacts and StepTimeline render tests), observed (scenarios 1 and 4 screenshots).
- Description requirement (running tasks are clearly indicated): observed (scenario 1 and 4 crops and the live-ticking comparison).
- Live updates keep the status current (no stale pill): test (state.ts and live-routes tests), observed (scenario 2).
- Nothing else regresses: test (all existing web, daemon and core tests, `pnpm -r build`, lint, typecheck), observed (`drive.py journey board`, `runs`, `task-page` and `blocked-run` pass; Needs you strip and Runs view are unchanged).

<!-- factory:end run 76 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 29bc5736-47eb-4cd0-88ac-b51841e55f9c:
Changed: Core: new computeRunStatus (engine/run-status.ts) giving 10 status kinds per run with only that kind's fields, plus RUN_STATUS_KIND, RUN_STATE_KIND, abortActorOf/ABORT_DECISION_PREFIX in constants.ts and a shared runStateChanges helper in human-wait.ts. review-blocks is built and unit-tested but unreachable until the engine records a fix-round-limit event. Daemon: `status` on RunSummary (task list openRun, project runs, /api/runs, run detail); live `run` messages carry `status` and `step` messages carry `runStatus`. Web: RunStatus types, lib/status.ts (one label/tone table, detail templates, queue position text), StatusPill component, useNowWhile hook (ticks only while a run is working), pill on the board card and the task page run header, spinner chip with elapsed time on running step rows, applyRunMessage/applyStepMessage copy status, CSS for pill tones, spinning ring and slower ring under reduced motion. The old state chip remains as fallback when the daemon sends no status. Small departure: the card keeps the queue position as a "#N in queue" note, since the queued status has no fields. Two commits on the branch.
Verified: pnpm -r build, pnpm -r typecheck and pnpm -r test all exit 0 (saved logs). Test counts: core 1109 passed (3 skipped), daemon 271 passed, web 394 passed. New tests: core run-status.test.ts (every state-to-kind mapping, each kind's fields, awaiting-human split order, earlier-round merge refusal ignored, review-blocks only with the input, abort comment round trip); daemon route tests for status on run detail, run list and task list, and live-routes tests for status on run and step messages; web tests for the label/tone table, detail text, StatusPill, TaskCard pills, running step chip, and the live reducer. Existing card tests were updated from chip classes to pill classes. There is no lint script in the repo, so no lint ran. No live app run or screenshots were done; the pill colour contrast was checked by reading the values only.
Left: Live demonstration through the verify-factory skill is not done (working pill with ticking ring, live change without reload, task page header and step chip, reduced motion, each kind in the real app, API output) and is left to the verify step. The mockup at spikes/run-timeline-mockup was never readable, so the pill's look follows the written spec and needs a visual check against the mockup. Needs-you strip and Runs view keep their old chips as planned. review-blocks needs a follow-up task that records the fix-round-limit event and passes it to computeRunStatus.
Evidence: /Users/josh/.factory/runs/76/evidence/build.log: pnpm -r build for core, daemon and web, exit 0
/Users/josh/.factory/runs/76/evidence/typecheck.log: pnpm -r typecheck for all packages, exit 0
/Users/josh/.factory/runs/76/evidence/tests-all-packages.log: pnpm -r test for core, daemon and web, all passing, exit 0

Review of run 76 by opus: blocks merging
The pill, the status table, the core status function and the live updates mostly match the plan, but the waiting time on board cards stops counting. TaskCard only ticks its clock while a run is working, so a ready, plan or question card keeps showing the time from when it rendered (often "waiting 0s") until the page reloads. Smaller issues: the abort actor comes from parsing a comment string, a working run between steps shows the previous step's growing time, status is now computed on every live step change without measurement, and TaskCard's doc comment is now attached to the wrong declaration.

Fix round 2 (review), session 29bc5736-47eb-4cd0-88ac-b51841e55f9c:
Changed: Problem 1 (frozen waiting time): TaskCard now ticks its clock whenever the pill shows a time that grows (new statusTicks in lib/status.ts: every kind except queued, blocked, aborted, merged), so ready, awaiting-plan, question, merge-refused, review-blocks and working cards all update each second. Problem 2: a working status carries startedAt only while a step is running; between steps it is null, so no stale elapsed time. Problem 3: the aborted actor and fromState now come from the newest run.aborted event (RUN_ABORTED_EVENT) for the run; I removed abortActorOf, ABORT_DECISION_PREFIX and the abort-comment test. Problem 4 (cost): Store.listEvents takes a `kind` filter applied in SQL, and runStateChanges and the blocked, merged and aborted lookups use it. I did not measure /api/runs or the live stream on a project with real history. Problem 5: moved CLOCK_TICK_MS above the TaskCard doc comment and rewrote the comment (grey queued pill, red blocked pill inside an orange card border, ticking). I kept the orange border on blocked cards; say if you want it red. Tests added: a fake-timer TaskCard test showing a ready card's waiting time going from 0s to 1m 05s, one showing no timer for a blocked card, a core test for the aborted event fields (ignoring other runs' events), and an updated working-without-running-step test. Committed.
Verified: pnpm -r build and pnpm -r typecheck exit 0. pnpm -r test exit 0 on the rerun: core 1108 passed (3 skipped), daemon 271 passed, web 396 passed. The first full run had one core failure, "reruns an interrupted review with a note", which timed out after 214 s against a 5 s limit, an apparent machine stall. That test passed alone in under a second and the full rerun passed, but I did not find a cause. Both logs are saved. No live app run was done this round.
Left: Problem 6 live checks are left to the verify step: rerun drive.py journey board on a fresh scratch instance, snap a ready card twice a few seconds apart to see the time advance, and provoke a queued run if a one-slot config allows. The query cost of computeRunStatus on a project with real history is still unmeasured; the SQL kind filter cuts the scans but I did not time it. Blocked cards keep the orange border with a red pill.
Evidence: /Users/josh/.factory/runs/76/evidence/round-2/round-2/build-and-typecheck.log: pnpm -r build and pnpm -r typecheck, exit 0
/Users/josh/.factory/runs/76/evidence/round-2/round-2/tests-all-packages.log: first full test run, exit 1; one core test (reruns an interrupted review with a note) timed out, everything else passed
/Users/josh/.factory/runs/76/evidence/round-2/tests-all-packages-rerun.log: full rerun of pnpm -r test, exit 0 (core 1108, daemon 271, web 396 passed)

Review of run 76 by opus: nothing blocks merging
The round 1 blocking finding is fixed: board cards now tick their waiting time for every time-based kind, and a fake-timer test covers it. The aborted actor now comes from the run.aborted event, and a working run with no running step no longer shows an old elapsed time. Still open, all non-blocking: a queued run was never seen live, nobody measured the cost of computing status on hot paths, and a blocked card shows its step twice.

Evidence for run 76: 7 pass, 5 fail
Failing: AC 1, AC 2, AC 3, AC 4, AC 5
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-119?run=76
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T05:44:09Z

---

executor: factory
run: 76
plan: waiting for approval

---

author: factory
created: 2026-12-11T14:23:01Z

---

executor: factory
run: 76
plan: sent back by cli; revising to version 2
comment: Please replan using the run status model designed for the new run history widget, so the board card and the task page share one status. The mockup is in the main checkout at spikes/run-timeline-mockup (not committed); the spec is below.

1. Core should compute a run status with one of 10 kinds: queued, working, awaiting-plan, question, merge-refused, review-blocks, ready, blocked, aborted, merged.
   - The run state picks the kind: done gives merged; aborted, blocked, queued and awaiting-plan map to themselves; claimed, worktree, prepare, plan, implement, fix, sync, verify, review, evidence and merging give working.
   - awaiting-human is split, checked in this order: an unanswered question gives question; a refused latest merge step in the current round gives merge-refused; a blocking last review with review.maxFixRounds used up gives review-blocks; anything else gives ready.
   - review-blocks needs an engine event for "fix round limit reached", which a separate task will add. Until that event exists, show ready.
2. Each kind carries the fields for one fixed detail template, and nothing else:
   - working: running step role, step number, step start time (so the web can show live elapsed time)
   - awaiting-plan, ready, review-blocks: when the wait started
   - question: the asking step's role, when it was asked
   - merge-refused: refusal reason, when the wait started
   - blocked: blocked step, when it blocked
   - aborted: actor, the state it stopped in
   - merged: merge time
3. The API should return it as `status` on run summaries and on the run detail. The web app should map kind to label and tone through one constant table; no wording logic in components.
4. The pill: filled and rounded, showing the label, a middle dot, then the detail. Tones: working is teal with a spinning ring in place of the dot (slower under prefers-reduced-motion); question, merge-refused, review-blocks, ready and awaiting-plan are orange ("needs you"); blocked is red; merged is green; queued and aborted are grey. Labels: Queued, Working, Plan ready for you, Question for you, Merge refused, Review blocks, your call, Ready for your review, Blocked, Aborted, Merged.
5. Use the pill on board cards and in the task page's run header. A running step row should also get a small spinner chip with its elapsed time.

---

author: factory
created: 2026-12-11T14:25:02Z

---

executor: factory
run: 76
plan: waiting for approval

---

author: factory
created: 2026-12-13T07:22:59Z

---

executor: factory
run: 76
plan: approved by web

---

author: factory
created: 2026-12-13T07:23:01Z

---

executor: factory 6de2aaa-dirty
run: 76
starting: implement

---

author: factory
created: 2026-12-13T22:03:13Z

---

executor: factory
run: 76
merged: 763c38197230f974ffeae61182fa3315f3bb59b1
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 76 (branch factory/TASK-119-r1) into main as commit 763c38197230f974ffeae61182fa3315f3bb59b1.

Round 1:
Changed: Core: new computeRunStatus (engine/run-status.ts) giving 10 status kinds per run with only that kind's fields, plus RUN_STATUS_KIND, RUN_STATE_KIND, abortActorOf/ABORT_DECISION_PREFIX in constants.ts and a shared runStateChanges helper in human-wait.ts. review-blocks is built and unit-tested but unreachable until the engine records a fix-round-limit event. Daemon: `status` on RunSummary (task list openRun, project runs, /api/runs, run detail); live `run` messages carry `status` and `step` messages carry `runStatus`. Web: RunStatus types, lib/status.ts (one label/tone table, detail templates, queue position text), StatusPill component, useNowWhile hook (ticks only while a run is working), pill on the board card and the task page run header, spinner chip with elapsed time on running step rows, applyRunMessage/applyStepMessage copy status, CSS for pill tones, spinning ring and slower ring under reduced motion. The old state chip remains as fallback when the daemon sends no status. Small departure: the card keeps the queue position as a "#N in queue" note, since the queued status has no fields. Two commits on the branch.
Verified: pnpm -r build, pnpm -r typecheck and pnpm -r test all exit 0 (saved logs). Test counts: core 1109 passed (3 skipped), daemon 271 passed, web 394 passed. New tests: core run-status.test.ts (every state-to-kind mapping, each kind's fields, awaiting-human split order, earlier-round merge refusal ignored, review-blocks only with the input, abort comment round trip); daemon route tests for status on run detail, run list and task list, and live-routes tests for status on run and step messages; web tests for the label/tone table, detail text, StatusPill, TaskCard pills, running step chip, and the live reducer. Existing card tests were updated from chip classes to pill classes. There is no lint script in the repo, so no lint ran. No live app run or screenshots were done; the pill colour contrast was checked by reading the values only.
Left: Live demonstration through the verify-factory skill is not done (working pill with ticking ring, live change without reload, task page header and step chip, reduced motion, each kind in the real app, API output) and is left to the verify step. The mockup at spikes/run-timeline-mockup was never readable, so the pill's look follows the written spec and needs a visual check against the mockup. Needs-you strip and Runs view keep their old chips as planned. review-blocks needs a follow-up task that records the fix-round-limit event and passes it to computeRunStatus.

Round 2:
Changed: Problem 1 (frozen waiting time): TaskCard now ticks its clock whenever the pill shows a time that grows (new statusTicks in lib/status.ts: every kind except queued, blocked, aborted, merged), so ready, awaiting-plan, question, merge-refused, review-blocks and working cards all update each second. Problem 2: a working status carries startedAt only while a step is running; between steps it is null, so no stale elapsed time. Problem 3: the aborted actor and fromState now come from the newest run.aborted event (RUN_ABORTED_EVENT) for the run; I removed abortActorOf, ABORT_DECISION_PREFIX and the abort-comment test. Problem 4 (cost): Store.listEvents takes a `kind` filter applied in SQL, and runStateChanges and the blocked, merged and aborted lookups use it. I did not measure /api/runs or the live stream on a project with real history. Problem 5: moved CLOCK_TICK_MS above the TaskCard doc comment and rewrote the comment (grey queued pill, red blocked pill inside an orange card border, ticking). I kept the orange border on blocked cards; say if you want it red. Tests added: a fake-timer TaskCard test showing a ready card's waiting time going from 0s to 1m 05s, one showing no timer for a blocked card, a core test for the aborted event fields (ignoring other runs' events), and an updated working-without-running-step test. Committed.
Verified: pnpm -r build and pnpm -r typecheck exit 0. pnpm -r test exit 0 on the rerun: core 1108 passed (3 skipped), daemon 271 passed, web 396 passed. The first full run had one core failure, "reruns an interrupted review with a note", which timed out after 214 s against a 5 s limit, an apparent machine stall. That test passed alone in under a second and the full rerun passed, but I did not find a cause. Both logs are saved. No live app run was done this round.
Left: Problem 6 live checks are left to the verify step: rerun drive.py journey board on a fresh scratch instance, snap a ready card twice a few seconds apart to see the time advance, and provoke a queued run if a one-slot config allows. The query cost of computeRunStatus on a project with real history is still unmeasured; the SQL kind filter cuts the scans but I did not time it. Blocked cards keep the orange border with a red pill.

Review: nothing blocked merging. The round 1 blocking finding is fixed: board cards now tick their waiting time for every time-based kind, and a fake-timer test covers it. The aborted actor now comes from the run.aborted event, and a working run with no running step no longer shows an old elapsed time. Still open, all non-blocking: a queued run was never seen live, nobody measured the cost of computing status on hot paths, and a blocked card shows its step twice.
<!-- SECTION:FINAL_SUMMARY:END -->
