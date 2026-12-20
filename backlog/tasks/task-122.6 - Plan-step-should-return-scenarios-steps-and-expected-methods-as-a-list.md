---
id: TASK-122.6
title: Plan step should return scenarios, steps and expected methods as a list
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:35Z'
updated_date: '2026-12-20T06:08:19Z'
labels:
  - engine
  - web
dependencies:
  - TASK-122.2
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 123000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The verification plan is one markdown string, and factory does not parse its Scenarios and Expected methods headings. In run 80 the plan's steps and verify's walkthrough rows did not line up (scenario 2 had 4 plan steps and 5 rows; scenario 5's four edge cases became one row), and the design's comparison of the method used with the method planned was never built. Scenario steps need ids to be shoulds. See 'Shoulds', 'Checked in the code' and build step 5 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The plan output has a list of scenarios, each with a one-line spec and its steps, and an expected method (observed, test or read) for each acceptance criterion and Definition of Done item
- [x] #2 The plan page in the web app shows the scenarios and methods for the operator to approve, and plans stored before this change still display
- [x] #3 When the plan is approved, factory writes a should for each scenario step
- [x] #4 Verify gets the step shoulds with their ids and returns one verdict for each; a step with no verdict shows as not reported on the page
- [x] #5 The walkthrough on the evidence page has one row per plan step, in plan order
- [x] #6 Coverage shows a pass as weak when the method used is weaker than the method the plan expected for that requirement
- [ ] #7 Tests cover the plan output, the step shoulds, a missing step verdict and the method comparison; a live run in a scratch factoryd shows a walkthrough whose rows match the plan's steps
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 85 verification plan

### Implementation plan

Approach: the plan step returns `scenarios` and `expectedMethods` as lists next to the `verificationPlan` markdown. Factory writes a should per scenario step when the plan is approved, verify answers each by id, and the evidence page and coverage read the lists. Old stored plans have no lists and keep working through the markdown. Build in small steps, running the narrow tests after each.

**1. Plan output (packages/core/src/engine/plan.ts)**
- Add to `planOutputSchema`: `scenarios: [{ name, spec (one line), steps: string[] (min 1) }]` (min 1 scenario, names unique via refine) and `expectedMethods: [{ kind: "ac"|"dod", number, method: observed|test|read }]`.
- Add both to `planStepOutputSchema` with `.default([])`, so plans stored earlier still parse. Add them to `PlanStepOutput`. Also export the inferred types (`PlanScenario`, `ExpectedMethod`).
- Rewrite `VERIFICATION_PLAN_CONTENT_INSTRUCTION` and `PLAN_OUTPUT_INSTRUCTION`: scenarios and methods go in the structured fields, and the `verificationPlan` markdown no longer repeats them. Keep the numbering rule (criteria numbered as after `criteriaChanges`).
- Add `verificationPlanMarkdown(plan)`: the stored markdown plus `### Scenarios` and `### Expected methods` sections rendered from the lists when present. For an old plan it returns the markdown unchanged. Use it wherever the plan text is handed on: `writeApprovedPlan` (via `approvedPlanText`), the verify prompt, the review prompt, the implement prompt (`approvedPlanLines`), and the plan revision prompt (engine.ts around lines 1184, 1545, 1652, 2381).
- Keep `VERIFICATION_METHODS` and fix its comment (observed is strongest). Add a `METHOD_STRENGTH` constant in constants.ts (observed 3, test 2, read 1, none 0).

**2. Step shoulds (statements.ts, store.ts, engine.ts)**
- statements.ts: add `planStepShouldRows(plan, planStepId)`. It writes one `should` row per scenario step, in plan order. Title `"<scenario>, step <n>: <text>"`; data `{ scenario, spec, step, text, planStepId }`; author factory. Extend `ShouldData`. `shouldRefsOf` ignores these rows because they have neither `source` nor `key`. Add `planStepShoulds(statements)`, returning the rows of the latest approved plan step in order.
- store.ts: `hasShoulds` must keep meaning "the run has its task shoulds". Exclude rows whose data has `planStepId`, for example with `json_extract(data,'$.planStepId') IS NULL`. Otherwise `writeShoulds` would skip the task shoulds, and `runEvidence` and the Approve tick would pick the rows path too early. Add `hasPlanStepShoulds(runId, planStepId)`.
- engine.ts `approvePlan`: inside the existing transaction, parse the latest done plan step output. When it has scenarios and the run has no step shoulds for that plan step id, call `store.addStatements(runId, null, run.round, planStepShouldRows(...))`. Approving twice, or a retry that re-plans, then neither duplicates rows nor mixes plan versions.

**3. Verify gets ids and returns one verdict per step (prompt.ts, verify-report.ts, statements.ts, engine.ts)**
- verify-report.ts: add `stepVerdicts: [{ should: string (id), frame?, caption, notObserved? }]` with `.default([])`, using the same one-of-frame-or-notObserved rule as the walkthrough steps. Keep `walkthrough`, `.default([])`, for runs whose plan has no step shoulds, so old reports and old runs still parse.
- prompt.ts: `VerifyPromptInput` gets `stepShoulds: {ref, scenario, spec, step, text}[]`. When there are some, the prompt lists them grouped by scenario with their ids and asks for exactly one `stepVerdicts` entry per id (a frame and caption, or `notObserved`), leaving `walkthrough` empty. With none, the current walkthrough instruction stays. Engine passes the list at line 1540.
- statements.ts: add `walkthroughFromStepVerdicts(report, stepShoulds)`. It returns the walkthrough shape in plan order, one step per plan step. A step with no verdict gets the constant text `NOT_REPORTED_STEP_TEXT` as `notObserved`. Verdicts naming an unknown id are dropped and logged, and the first of two verdicts for one id wins. `verifyRows` writes one verdict row per plan step, with `replyTo: [stepShouldRef]`, status `pass` or `not reported`, and the existing `WalkthroughVerdictData`. Steps with no verdict also get a `not reported` row, so effective status and the page agree.
- engine.ts evidence step (line ~2984) and `latestVerifyReport`: when the run has step shoulds, normalise the report's `walkthrough` with `walkthroughFromStepVerdicts` before `checkWalkthrough`. Frame checking, `droppedFrameRows` and `deriveProblems` then work on the plan-ordered list unchanged. `pageFromStatements` already builds the walkthrough in row order, which is now plan order, so the page gets one row per plan step. The unobserved-scenario problems and the scorecard continue to work.

**4. Method comparison (evidence-page.ts, evidence-from-rows.ts, engine.ts)**
- Add optional `plannedMethods: Record<string, method>` (keyed `AC 3`, `DoD 1`) to `PageInput` and to `RowsPageExtras`. The engine builds it from `approvedPlan(runId).expectedMethods` in `runEvidence` and in `writeEvidenceFromRows`.
- `assess`: after the existing weak cases, if the entry passes and `METHOD_STRENGTH[entry.method] < METHOD_STRENGTH[planned]`, return `weak("pass, <method> (plan: <planned>)", ...)`. That gives a yellow row in Coverage and a yellow "only weakly shown" problem under Unobserved or weakly checked, and `factoryRows` records it. Nothing changes when the plan named no method or the method is as strong or stronger.

**5. Daemon and web (api-routes.ts, types.ts, PlanReview.tsx, css)**
- api-routes.ts `planDetail`: the spread already returns the new fields. Add `scenarios` and `expectedMethods` to each entry in `versions`.
- web types.ts: add optional `scenarios` and `expectedMethods` to `PlanDetail` and `PlanVersion`.
- PlanReview.tsx: add "Scenarios" (per scenario the name, the one-line spec and the numbered steps) and "Expected methods" (AC n / DoD n with a method chip) blocks after the Verification plan, in `PlanView` and in each earlier version. Show nothing when the lists are absent (a plan stored before this change, whose markdown already holds them). Export the heading constants like the other headings.

**6. Tests**
- plan.test.ts: schema accepts and rejects (empty steps, duplicate scenario names, bad method); old stored output parses with empty lists; `verificationPlanMarkdown` renders and passes old plans through; prompt text.
- statements.test.ts: `planStepShouldRows`; `verifyRows` with step verdicts, a missing verdict (not reported), an unknown id and a duplicate id.
- store test: `hasShoulds` ignores step shoulds.
- engine.test.ts: approval writes one should per step once; the first verify still writes the task shoulds; the verify prompt lists ids; a full run to evidence gives one walkthrough row per plan step in plan order (reuse the run 37 fixture style).
- evidence-page tests: read where the plan said observed gives a weak row and problem; a stronger method or no planned method gives none.
- evidence-from-rows test: row order equals plan order with a not-reported row.
- plan-detail.test.ts and PlanReview.test.tsx: new blocks, and a legacy plan without lists.
- Narrow runs while building (`pnpm --filter @factory/core test -- plan statements evidence engine`, then daemon and web); `pnpm -r test` once at the end, with the summary line pasted in the task notes.

**7. Memory, design and skill docs**
- Update `_memory/basicTruths/systemArchitecture.md` (plan step output, approvePlan writes step shoulds, verify prompt and report, evidence page coverage). Update `repoStructure.md` only if files are added; otherwise record why not.
- `factory-design.md` section 8.1: change "Factory does not parse the sections yet" and the "Not yet built: comparing the method" sentences in the TASK-82.5 paragraph to Built (TASK-122.6). `run-statements.md`: mark build step 5 built, add build decisions (stepVerdicts instead of reusing walkthrough, planStepId guard, `hasShoulds` exclusion, verdict row for a missing step), and update the "Plan output" bullet under Checked in the code. `evidence-presentation.md`: note that the planned-method comparison is built.
- If `.claude/skills/verify-factory/features/plan-approval.md` describes the plan page or walkthrough, add the new blocks.

### Verification plan

All checks below name the acceptance criteria and Definition of Done items by number: AC 1 to 7 are the task's seven acceptance criteria (none are amended, added or removed), DoD 1 to 3 are its three Definition of Done items.

### Scenarios

1. Plan output has scenarios, steps and methods (covers AC 1)
   - One-line spec: the plan step returns the structured lists and the markdown no longer repeats them.
   - Steps:
     1. Run the schema tests with a valid plan (2 scenarios, 3 steps, methods for every AC and DoD item).
     2. Run them with an empty step list, duplicate scenario names and an unknown method, and expect rejection.
     3. Parse a plan stored before the change (no lists) and expect empty lists.
     4. Read the plan prompt text and confirm it asks for the lists.
2. Operator reviews a plan on the plan page (covers AC 2)
   - One-line spec: the page shows scenarios and methods, and an old plan still renders.
   - Steps:
     1. Launch a scratch factoryd with `$S/launch.sh` (verify-factory skill).
     2. Seed a task with `$S/seed-agent-task.sh plain`.
     3. Open `/p/vf-demo/t/<TASK-ID>` with `$S/drive.py snap ... --focus ".plan-view"` while the run is at awaiting-plan.
     4. Check the Scenarios block (names, specs, numbered steps) and the Expected methods block, and the ARIA snapshot.
     5. Open a run whose plan was stored without lists (a PlanReview test with a legacy plan, or a seeded older store row) and check it shows the markdown only, with no error banner.
3. Approving the plan writes step shoulds (covers AC 3)
   - One-line spec: approval writes one should per scenario step, once.
   - Steps:
     1. Approve in the scratch app (`factory approve <run-id>` or Confirm approve plan).
     2. Query `sqlite3 -readonly <home>/state.db "select ref,kind,title,data from statements where run_id=<id> and kind='should'"` and count the step rows against the plan's steps.
     3. Call approvePlan again in the engine test and confirm no duplicate rows.
     4. Confirm the task shoulds are still written before the first verify (the `hasShoulds` test).
4. Verify answers each step by id (covers AC 4)
   - One-line spec: the verify prompt lists step ids and the report gets one verdict per step.
   - Steps:
     1. In the engine test, read the verify prompt and check the ids are listed.
     2. Feed a report with all steps answered, and check one verdict row per step replying to its should.
     3. Feed a report that omits one step, and check a `not reported` row and a Not observed line saying it was not reported.
     4. Feed an unknown id and a duplicate id, and check the unknown one is dropped and the first duplicate wins.
5. Walkthrough rows match the plan (covers AC 5)
   - One-line spec: the evidence page has one row per plan step, in plan order.
   - Steps:
     1. In the scratch run, let the plan finish and the run reach awaiting-human (about 90 s after approval).
     2. Open the evidence page with `$S/drive.py snap /p/vf-demo/t/<TASK-ID> evidence --focus` on the Walkthrough section.
     3. Compare the row count and order with the plan's steps from the API (`$S/drive.py api /api/runs/<id>`).
     4. Also check the evidence.md in the evidence folder.
6. A pass by a weaker method than planned shows as weak (covers AC 6)
   - One-line spec: Coverage marks a pass whose method is weaker than the planned one.
   - Steps:
     1. Unit test: planned observed, used read gives a yellow row with status "pass, read (plan: observed)" and a weak problem.
     2. Unit test: planned test, used observed gives green.
     3. Unit test: no planned method gives today's result.
     4. Unit test: planned read, used read gives green.
     5. In the live run, read the Coverage table and check the row for each criterion against the plan's methods.
7. Empty and legacy cases (covers AC 2, AC 4, AC 5)
   - One-line spec: runs without a plan list behave as before.
   - Steps:
     1. A run whose plan has no scenarios (old stored plan) gets no step shoulds.
     2. The verify prompt keeps the old walkthrough text.
     3. The evidence page uses the report's walkthrough.
     4. The run 37 fixture test still produces the same page.

### Expected methods

- AC 1 (plan output has scenarios, steps and methods): test (plan.test.ts schema and prompt assertions), plus read of the stored plan JSON in the live run.
- AC 2 (plan page shows scenarios and methods; old plans still display): observed (screenshot of the plan page in the scratch app), plus test (PlanReview.test.tsx including a legacy plan).
- AC 3 (approval writes a should per step): test (engine test counting rows and checking idempotence), plus observed (state.db query after approving in the scratch app).
- AC 4 (verify gets ids and returns one verdict each; missing shows as not reported): test (prompt, `verifyRows` and engine assertions, including a missing step), plus observed in the live evidence page. A missing verdict cannot be forced from a live Haiku run, so the test covers it.
- AC 5 (one walkthrough row per plan step, in order): observed (evidence page in the scratch run compared with the plan's steps), plus test (evidence-from-rows order test).
- AC 6 (weak when method weaker than planned): test (evidence-page assertions for weaker, equal, stronger and unplanned), plus observed (Coverage row in the live run when the data allows it).
- AC 7 (tests cover plan output, step shoulds, missing verdict, method comparison; live scratch run matches): test for the tests named. The live run is observed, with the screenshot and the CLI transcript.
- DoD 1 (basicTruths reviewed): read (diff of systemArchitecture.md and repoStructure.md, or the recorded reason).
- DoD 2 (factory-design.md reconciled): read (diff of factory-design.md section 8.1, run-statements.md build step 5, and evidence-presentation.md).
- DoD 3 (narrow tests pass, full `pnpm -r test` once, summary pasted in the task notes): test (the command output).

### Edge cases and nearby features to re-check

- Re-run the existing run 37 fixture tests (rows page versus report page equality); they must pass unchanged.
- `hasShoulds` still drives the choice between the rows page and `evidence_results`, and the Approve tick via `passedItemNumbersFromStatements`.
- The plan send-back and revision flow still shows earlier versions, now with their lists.
- A plan whose scenarios are given but whose expected methods omit a criterion gives no weak mark for it.
- A step whose frame file is dropped by `checkWalkthrough` still gets the dropped-frame row.
- The review prompt and the implement prompt still carry the full plan text, now with the rendered lists.

### Running-app check and cost

I plan the scratch factoryd check with the verify-factory skill: `$S/launch.sh`, `$S/doctor.sh`, `$S/seed-agent-task.sh plain`, plan approval by `factory approve <run-id>`, `$S/drive.py snap` for the plan page and the evidence page, `$S/drive.py api /api/runs/<id>`, `sqlite3 -readonly` on state.db, then `$S/cleanup.sh`.

- Expected cost: about $0.3 to $0.5 for one `plain` run (the scratch cap is $0.50 per run, and the larger plan output may push it toward the cap).
- A second run, to repeat the check if the first hits the cap, is another $0.5.
- The total is at most $1.0, under the $2 allowance.
- No check depends on approval.
- I plan to check the missing-verdict case in tests only, since a live Haiku run cannot be made to omit a step on demand.

<!-- factory:end run 85 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 7f1529c1-9ba2-427e-9718-abe8dbdd19d4:
Changed: The plan step now returns `scenarios` (name, one-line spec, steps) and `expectedMethods` (ac or dod, number, observed/test/read) as lists next to the `verificationPlan` markdown. They are committed on the branch in two commits.

Core:
- `plan.ts`: the plan schema and prompt text ask for the lists, and the stored form defaults both to `[]`. `verificationPlanMarkdown` renders them back as `### Scenarios` and `### Expected methods`. That text goes to the task's plan section and to the verify, review, implement and plan-revision prompts.
- Step shoulds: `approvePlan` writes one should per scenario step in its transaction, once per plan step, and none for an old plan. `hasShoulds` ignores these rows, so the first verify still writes the task shoulds. New `hasPlanStepShoulds` in the store.
- Verify: the prompt lists the step ids and asks for one `stepVerdicts` entry per id. A step with no verdict shows as "not reported", an unknown id is dropped and logged, and the first of two verdicts for one id wins. `walkthrough` stays for plans without step shoulds.
- Evidence page: it rebuilds the walkthrough from the verdicts in plan order, one row per plan step.
- Method comparison: `METHOD_STRENGTH` is new. A pass by a method weaker than the plan expected shows as `pass, read (plan: observed)`, with a yellow Coverage row and a yellow weak problem.

Daemon and web: the run detail API returns `scenarios` and `expectedMethods` for the plan and each version. `PlanReview.tsx` shows Scenarios and Expected methods blocks (also in earlier versions) and nothing for a plan stored without the lists.

Docs: updated `systemArchitecture.md`, `factory-design.md` (section 8.1), `run-statements.md` (build step 5 built, plus a new build-decisions section), `evidence-presentation.md` and `verify-factory/features/plan-approval.md`. `repoStructure.md` needs no change because no files were added.
Verified: - Typecheck: `pnpm -r typecheck` exits 0.
- Full test run: `pnpm -r test` exits 0 on the final code. Core had 1235 passed and 3 skipped, daemon 272 passed, web 401 passed.
- The first full core run had failures: 15 in `plan.test.ts` and `verify-report.test.ts`, which my schema change had broken, so I updated those tests. Three others (the backlog adapter integration test, a concurrency test and a sendBack test) failed in that run but passed when rerun alone, and the final run is clean. I did not run the original code to confirm those three were flaky already.
- New tests:
  - Plan schema accepts and rejects, an old stored plan parses with empty lists, and the markdown rendering and prompt text.
  - Step should rows, `verifyRows` with a missing, unknown and duplicate verdict, and the rows-page order.
  - `hasShoulds` and `hasPlanStepShoulds`.
  - The method comparison for weaker, equal, stronger and unplanned.
  - Plan detail API and the plan view, including a legacy plan.
  - Engine tests for approval writing step shoulds once, the verify prompt listing ids, and an end-to-end run giving a plan-ordered walkthrough in `evidence.md` with a not-reported step.
- Existing run 37 fixture tests still pass; I only added `stepVerdicts: []` to the typed report fixtures.
- Not done: the live scratch factoryd check (plan page screenshot, `state.db` query, evidence page). The task text leaves live demonstrations to the verify step. AC 7's live-run part is therefore unproven.
Left: The live scratch factoryd check is for the verify step, following the `plan-scenarios` item added to `verify-factory/features/plan-approval.md`. It covers the plan page screenshot, the `state.db` should rows, and the evidence walkthrough matching the plan's steps. No background processes are running.
Evidence: /Users/josh/.factory/runs/85/evidence/typecheck.log: `pnpm -r typecheck` output with exit code 0
/Users/josh/.factory/runs/85/evidence/full-test.log: `pnpm -r test` output for core, daemon and web with exit code 0 and the per-package pass counts

Review of run 85 by opus: nothing blocks merging
The diff meets the seven acceptance criteria in substance: the plan lists, the step shoulds written at approval, verify answering by id, a walkthrough in plan order and the weak-method mark in Coverage. Two yellow gaps remain. A frame that factory drops does not reply to its step should, and expected-method numbers can point at the wrong criterion when the plan also changes the criteria. The DoD 3 test summary line and the DoD 1 reasoning for repoStructure.md are not shown, and the weak mark was never observed live.

Evidence for run 85: 11 pass, 1 fail
Failing: check 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.6?run=85

Fix round 2 (human comment), session 7f1529c1-9ba2-427e-9718-abe8dbdd19d4:
Changed: All three review points are addressed and committed.

1. **Method numbers vs criteria changes.**
   - The schema description and the plan prompt now tell the planner to number `expectedMethods` as the criteria are numbered after `criteriaChanges`.
   - A new `checkExpectedMethods` in `plan.ts` runs when the plan step saves its output.
   - It counts the acceptance criteria as current minus removed plus added, and the definition of done items as they are.
   - It drops entries whose number is out of range, keeps the first entry when an item is named twice, and logs each drop.
   - It also logs the items that have no method.
   - The stored plan keeps only the kept methods, so a repeated item can no longer reach `plannedMethods` or the React list (which also gets an index in its key).
   - I did not remap numbers through `resolveCriteriaChanges`. Number-mismatch is handled by the prompt instruction plus the range and duplicate check. A method meant for old AC 4 that lands on a still-valid number cannot be detected from the numbers alone.
2. **Doc.** `systemArchitecture.md` no longer says the API returns the rendered plan text. It now says the API returns the raw markdown with the lists beside it, and describes the new check.
3. **Empty scenarios.** `scenarios` no longer needs `min(1)`. The prompt and field description say to return an empty list when the change has no user-facing flow. An empty list writes no step shoulds, so the run keeps the report's walkthrough.
4. **Defensive fix.** The engine tolerates a plan result with no lists, as in older test fixtures.
Verified: - `pnpm -r typecheck` exits 0.
- `pnpm -r test` exits 0 on the final code.
- New tests: `checkExpectedMethods` (out of range, repeated item, missing items), the empty scenario list is accepted, and an engine test showing a stored plan drops a repeated item and an out-of-range number.
- An intermediate full run failed 9+ plan-step engine tests because the engine read `expectedMethods` from fixtures with no lists. I fixed that and reran the full suite.
- Not run: a live scratch factoryd check, which is left to the verify step.
Left: Nothing. The live scratch factoryd check is still for the verify step. No background processes are running.
Evidence: /Users/josh/.factory/runs/85/evidence/round-2/typecheck.log: `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/85/evidence/round-2/full-test.log: `pnpm -r test` for core, daemon and web, exit 0

Fix round 3 (failed verify), session 7f1529c1-9ba2-427e-9718-abe8dbdd19d4:
Changed: I made the one failing daemon test retry its by-hand `backlog task edit` and committed it; no product code changed this round. The test in `packages/daemon/src/engine-host.test.ts` ("approves the plan when the operator moves the task to the active status by hand") now runs the status edit through `editTaskStatusWithRetry`. The helper tries up to 8 times, 250 ms apart, and only when the CLI says "being modified by another process". Any other error is rethrown at once.
Verified: - Cause: the backlog CLI refused the test's own status edit because the factoryd under test (a real daemon) held a lock on the task file at that moment. In the failing run, `pnpm -r` ran the core, daemon and web test suites in parallel.
- This task's changes do not touch that path: they add no backlog write when a plan is awaiting approval.
- `src/engine-host.test.ts` passed 3 times out of 3 when run alone (13/13 each time).
- After the change, `pnpm -r typecheck` and the full `pnpm -r test` both exit 0.
- The retry matches on the CLI's message text because the CLI gives no error code. I used it only in a test helper.
- No test was skipped, weakened or deleted. I treated the test's single unretried CLI call as the part that was wrong for a concurrent daemon.
Left: 
Evidence: /Users/josh/.factory/runs/85/evidence/round-3/typecheck.log: `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/85/evidence/round-3/full-test.log: full `pnpm -r test` for core, daemon and web, exit 0

Fix round 4 (failed verify), session 7f1529c1-9ba2-427e-9718-abe8dbdd19d4:
Changed: I added `packages/core/vitest.config.ts` with a 60 second per-test limit (it was the 5 second default) and committed it. No test or product code changed.
Verified: - The three failing tests (the backlog adapter integration test, "warns once when the session sends init twice" and the resume test) are real-process tests with no assertion problem. They hit the 5 second default while `pnpm -r test` ran core, daemon and web at once on a loaded machine.
- Your own rerun with `--testTimeout=60000` passed 533 tests, which matches that cause. These tests passed alone in my earlier rounds.
- `pnpm -r typecheck` and the full `pnpm -r test` both exit 0 with the config in place.
- The new config sits outside `src`, so the core build and typecheck are unaffected.
- This raises a limit and does not weaken any assertion. I did not reproduce the 5 second failures: the machine was not under that load when I ran them.
Left: 
Evidence: /Users/josh/.factory/runs/85/evidence/round-4/typecheck.log: `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/85/evidence/round-4/full-test.log: full `pnpm -r test` for core, daemon and web, exit 0

Review of run 85 by opus: nothing blocks merging
Nothing blocks the merge. Round 1 had no blocking findings, and this round fixes the expected-method numbering and the systemArchitecture.md sentence about the API. Still open: dropped frames still reply to no step should, the plan prompt still sends edge cases to both the markdown and the steps, and this round's verify did not do the live scratch run that AC 7 asks for.

Evidence for run 85: 9 pass, 2 fail
Failing: AC 7, DoD 1
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.6?run=85
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T06:21:15Z

---

executor: factory
run: 85
plan: waiting for approval

---

author: factory
created: 2026-12-19T05:03:40Z

---

executor: factory
run: 85
plan: approved by web

---

author: factory
created: 2026-12-19T05:03:42Z

---

executor: factory c7bf790-dirty
run: 85
starting: implement

---

author: factory
created: 2026-12-19T06:21:09Z

---

executor: factory
run: 85
sent back by: web
fix round: 2
comment: Expected-method numbers can point at the wrong criterion when the plan also changes the acceptance criteria · AC 6 (weak when the method is weaker than planned), AC 1 (expected method for each AC and DoD item)

Expected: The 'AC n' a method names should be the same item that Coverage later labels 'AC n'.
Actual: expectedMethods numbers are 'as numbered in the verification plan' (expectedMethodSchema description). The plan is made against the task's current criteria, but criteriaChanges can remove criteria, which renumbers the rest, and add new ones. The task shoulds and Coverage results use the numbering after the change, while plannedMethods (engine.ts plannedMethods) keys on the plan's own numbers. After a removal, a method meant for old AC 3 is applied to new AC 3 (the old AC 4), and an added criterion may get no method or the wrong one. Passed, limited: Not seen live, because the live run planned read and used read..
Comments: The schema also does not check that every AC and DoD item has a method, or that numbers are in range and unique. Duplicate entries silently resolve to the last one in Object.fromEntries and give a duplicate React key in ExpectedMethodsView. Verify reported pass for AC 1, AC 6; review found a problem here.
Proposed fix: Tell the plan prompt to number expectedMethods after its criteriaChanges are applied, and check this at parse time or approval (reject numbers out of range or duplicated, and log missing items). Alternatively, remap the numbers through resolveCriteriaChanges when the plan is approved.

🟢 systemArchitecture.md says the API returns the rendered plan text, but the API returns the raw markdown plus the lists · DoD 1 (basicTruths reviewed)

Expected: The doc should match the code.
Actual: systemArchitecture.md says verificationPlanMarkdown renders the lists 'for the task's plan text, the verify, review, implement and revision prompts and the API'. api-routes.ts planDetail returns output.data.verificationPlan (the raw markdown) with separate scenarios and expectedMethods. That is correct behavior, since the page would otherwise show the lists twice.
Comments: Verify reported pass for DoD 1; review found a problem here.
Proposed fix: Remove 'and the API' from that sentence, or say the API returns the lists separately.

🟡 A plan must have at least one scenario: planOutputSchema has scenarios.min(1), so a task with no user-facing flow must still invent one. · - fix this.

---

author: factory
created: 2026-12-19T06:40:55Z

---

executor: factory
run: 85
blocked: verify
reason: failing tests listed in testRun.failures do not appear in the transcript: packages/daemon src/engine-host.test.ts > factoryd run engine > approves the plan when the operator moves the task to the active status by hand, then claims and implements

---

author: factory
created: 2026-12-20T01:19:45Z

---

executor: factory
run: 85
resumed by: web
from step: verify

---

author: factory
created: 2026-12-20T02:00:54Z

---

executor: factory
run: 85
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-20T05:33:34Z

---

executor: factory
run: 85
resumed by: web
from step: verify

---

author: factory
created: 2026-12-20T06:08:18Z

---

executor: factory
run: 85
merged: 8e4d9e94af6e6764133f53d261371e53b232a77c
branch: feature/TASK-122
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 85 (branch factory/TASK-122.6-r1) into feature/TASK-122 as commit 8e4d9e94af6e6764133f53d261371e53b232a77c.

Round 1:
Changed: The plan step now returns `scenarios` (name, one-line spec, steps) and `expectedMethods` (ac or dod, number, observed/test/read) as lists next to the `verificationPlan` markdown. They are committed on the branch in two commits.

Core:
- `plan.ts`: the plan schema and prompt text ask for the lists, and the stored form defaults both to `[]`. `verificationPlanMarkdown` renders them back as `### Scenarios` and `### Expected methods`. That text goes to the task's plan section and to the verify, review, implement and plan-revision prompts.
- Step shoulds: `approvePlan` writes one should per scenario step in its transaction, once per plan step, and none for an old plan. `hasShoulds` ignores these rows, so the first verify still writes the task shoulds. New `hasPlanStepShoulds` in the store.
- Verify: the prompt lists the step ids and asks for one `stepVerdicts` entry per id. A step with no verdict shows as "not reported", an unknown id is dropped and logged, and the first of two verdicts for one id wins. `walkthrough` stays for plans without step shoulds.
- Evidence page: it rebuilds the walkthrough from the verdicts in plan order, one row per plan step.
- Method comparison: `METHOD_STRENGTH` is new. A pass by a method weaker than the plan expected shows as `pass, read (plan: observed)`, with a yellow Coverage row and a yellow weak problem.

Daemon and web: the run detail API returns `scenarios` and `expectedMethods` for the plan and each version. `PlanReview.tsx` shows Scenarios and Expected methods blocks (also in earlier versions) and nothing for a plan stored without the lists.

Docs: updated `systemArchitecture.md`, `factory-design.md` (section 8.1), `run-statements.md` (build step 5 built, plus a new build-decisions section), `evidence-presentation.md` and `verify-factory/features/plan-approval.md`. `repoStructure.md` needs no change because no files were added.
Verified: - Typecheck: `pnpm -r typecheck` exits 0.
- Full test run: `pnpm -r test` exits 0 on the final code. Core had 1235 passed and 3 skipped, daemon 272 passed, web 401 passed.
- The first full core run had failures: 15 in `plan.test.ts` and `verify-report.test.ts`, which my schema change had broken, so I updated those tests. Three others (the backlog adapter integration test, a concurrency test and a sendBack test) failed in that run but passed when rerun alone, and the final run is clean. I did not run the original code to confirm those three were flaky already.
- New tests:
  - Plan schema accepts and rejects, an old stored plan parses with empty lists, and the markdown rendering and prompt text.
  - Step should rows, `verifyRows` with a missing, unknown and duplicate verdict, and the rows-page order.
  - `hasShoulds` and `hasPlanStepShoulds`.
  - The method comparison for weaker, equal, stronger and unplanned.
  - Plan detail API and the plan view, including a legacy plan.
  - Engine tests for approval writing step shoulds once, the verify prompt listing ids, and an end-to-end run giving a plan-ordered walkthrough in `evidence.md` with a not-reported step.
- Existing run 37 fixture tests still pass; I only added `stepVerdicts: []` to the typed report fixtures.
- Not done: the live scratch factoryd check (plan page screenshot, `state.db` query, evidence page). The task text leaves live demonstrations to the verify step. AC 7's live-run part is therefore unproven.
Left: The live scratch factoryd check is for the verify step, following the `plan-scenarios` item added to `verify-factory/features/plan-approval.md`. It covers the plan page screenshot, the `state.db` should rows, and the evidence walkthrough matching the plan's steps. No background processes are running.

Round 2:
Changed: All three review points are addressed and committed.

1. **Method numbers vs criteria changes.**
   - The schema description and the plan prompt now tell the planner to number `expectedMethods` as the criteria are numbered after `criteriaChanges`.
   - A new `checkExpectedMethods` in `plan.ts` runs when the plan step saves its output.
   - It counts the acceptance criteria as current minus removed plus added, and the definition of done items as they are.
   - It drops entries whose number is out of range, keeps the first entry when an item is named twice, and logs each drop.
   - It also logs the items that have no method.
   - The stored plan keeps only the kept methods, so a repeated item can no longer reach `plannedMethods` or the React list (which also gets an index in its key).
   - I did not remap numbers through `resolveCriteriaChanges`. Number-mismatch is handled by the prompt instruction plus the range and duplicate check. A method meant for old AC 4 that lands on a still-valid number cannot be detected from the numbers alone.
2. **Doc.** `systemArchitecture.md` no longer says the API returns the rendered plan text. It now says the API returns the raw markdown with the lists beside it, and describes the new check.
3. **Empty scenarios.** `scenarios` no longer needs `min(1)`. The prompt and field description say to return an empty list when the change has no user-facing flow. An empty list writes no step shoulds, so the run keeps the report's walkthrough.
4. **Defensive fix.** The engine tolerates a plan result with no lists, as in older test fixtures.
Verified: - `pnpm -r typecheck` exits 0.
- `pnpm -r test` exits 0 on the final code.
- New tests: `checkExpectedMethods` (out of range, repeated item, missing items), the empty scenario list is accepted, and an engine test showing a stored plan drops a repeated item and an out-of-range number.
- An intermediate full run failed 9+ plan-step engine tests because the engine read `expectedMethods` from fixtures with no lists. I fixed that and reran the full suite.
- Not run: a live scratch factoryd check, which is left to the verify step.
Left: Nothing. The live scratch factoryd check is still for the verify step. No background processes are running.

Round 3:
Changed: I made the one failing daemon test retry its by-hand `backlog task edit` and committed it; no product code changed this round. The test in `packages/daemon/src/engine-host.test.ts` ("approves the plan when the operator moves the task to the active status by hand") now runs the status edit through `editTaskStatusWithRetry`. The helper tries up to 8 times, 250 ms apart, and only when the CLI says "being modified by another process". Any other error is rethrown at once.
Verified: - Cause: the backlog CLI refused the test's own status edit because the factoryd under test (a real daemon) held a lock on the task file at that moment. In the failing run, `pnpm -r` ran the core, daemon and web test suites in parallel.
- This task's changes do not touch that path: they add no backlog write when a plan is awaiting approval.
- `src/engine-host.test.ts` passed 3 times out of 3 when run alone (13/13 each time).
- After the change, `pnpm -r typecheck` and the full `pnpm -r test` both exit 0.
- The retry matches on the CLI's message text because the CLI gives no error code. I used it only in a test helper.
- No test was skipped, weakened or deleted. I treated the test's single unretried CLI call as the part that was wrong for a concurrent daemon.

Round 4:
Changed: I added `packages/core/vitest.config.ts` with a 60 second per-test limit (it was the 5 second default) and committed it. No test or product code changed.
Verified: - The three failing tests (the backlog adapter integration test, "warns once when the session sends init twice" and the resume test) are real-process tests with no assertion problem. They hit the 5 second default while `pnpm -r test` ran core, daemon and web at once on a loaded machine.
- Your own rerun with `--testTimeout=60000` passed 533 tests, which matches that cause. These tests passed alone in my earlier rounds.
- `pnpm -r typecheck` and the full `pnpm -r test` both exit 0 with the config in place.
- The new config sits outside `src`, so the core build and typecheck are unaffected.
- This raises a limit and does not weaken any assertion. I did not reproduce the 5 second failures: the machine was not under that load when I ran them.

Review: nothing blocked merging. Nothing blocks the merge. Round 1 had no blocking findings, and this round fixes the expected-method numbering and the systemArchitecture.md sentence about the API. Still open: dropped frames still reply to no step should, the plan prompt still sends edge cases to both the markdown and the steps, and this round's verify did not do the live scratch run that AC 7 asks for.
<!-- SECTION:FINAL_SUMMARY:END -->
