---
id: TASK-105
title: auto-approve plans, merges based on configurable prompt + confidence interval
status: In Progress
assignee:
  - '@factory'
created_date: '2026-12-10T18:48:00Z'
updated_date: '2026-12-23T08:27:07Z'
labels:
  - needs-fleshingout
  - factory:implement
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
wfor low-impact and high-certainty situations, some questions like "does this need a plan" "does this plan need review" "does this evidence need review before merging" could be answered in the negative, requiring less human review. we should have a component that returns a verdict, confidence, and rationale for these decisions, factory.yaml config that lets us customize the criteria/prompts and the confidence threshold to use for each gate.

we'll also need to figure out how to show this activity once it's happened so human is aware of activity, and we need the ability to reverse these decisions (or tag items as must-review)
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 factory.yml should accept an autoApprove block with plan and merge gates, each with enabled (default false), prompt, threshold between 0 and 1, undoWindowSeconds (default 300, 0 means immediate) and optional model, and reject unknown keys and out-of-range values
- [ ] #2 An evaluator should return a verdict, a confidence and a rationale, and a malformed, failed or timed-out evaluation should leave the run waiting for a human without blocking it
- [ ] #3 With the plan gate enabled, a verdict of approve at or above the threshold should show a pending auto-approval with a deadline and, when the window ends, approve the plan as actor evaluator; a lower confidence should leave the run in awaiting-plan with the rationale recorded
- [ ] #4 With the merge gate enabled, an awaiting-human run should be auto-approved only when the verdict clears the threshold and there is no open red problem, check-after-merge item, open question, or failed or missing verify or review
- [ ] #5 A task label (default must-review) or a per-run flag should make every gate require a human, and the flag should be settable from the web app, the API and the CLI
- [ ] #6 Undo during the window should cancel the pending approval, record an auto-undone decision and flag the run must-review, and a manual approve, send back or abort during the window should win; a restart should keep the deadline and not evaluate the same gate and round twice
- [ ] #7 Each auto-approval, refusal and undo should be recorded as a decision with verdict, confidence and rationale, shown with an auto marker in the task page Decisions section, in a task comment, and on the board card and Runs view
- [ ] #8 With no autoApprove config the existing plan and merge approval flows should behave exactly as before
- [ ] #9 Docs (configuration, CLI, web app, workflow) and the factory design document should describe the gates and the undo window, with rejected alternatives recorded in the design
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 128 verification plan

### Implementation plan

1. Config (`packages/core/src/config/schema.ts`): strict `autoApprove` block in `projectConfigSchema` with `plan` and `merge` gates, each `{enabled: false, prompt, threshold: 0..1 (default 0.9), undoWindowSeconds: >=0 (default 300), model?}` plus `mustReviewLabel` (default `must-review`); defaults as exported constants. Update `docs/configuration.md` (docs.test.ts requires every field path).
2. Store: migration widening the `decisions.kind` check with `auto-approve-plan`, `auto-approve-merge`, `auto-refused`, `auto-undone`; add a nullable JSON `data` column on decisions for verdict, confidence, rationale and gate. Update `Store.addDecision` and the run detail decision mapping. Events `run.autoApprovalPending` ({gate, round, decisionId, until}), `run.autoApprovalCancelled`, `run.mustReview` ({on}).
3. Evaluator (`engine/auto-gate.ts`): pure prompt builders, zod output `{verdict: approve|review, confidence, rationale}` and a rules function applying the threshold and the fixed human-required rules (`openThreads`, check-after-merge, missing verify or review, open question, must-review label or flag). It runs as a read-only agent step through `runAgentStep` with a step row so cost shows. A failed, malformed or timed-out evaluation records `auto-refused` and leaves the run waiting; it never blocks.
4. Plan gate: after `parkForPlanApproval` parks the run, when enabled and not must-review, evaluate once per run and plan version. Approve with undoWindowSeconds 0 calls `approvePlan(runId, "evaluator")` straight away; otherwise record the decision and the pending event with a deadline.
5. Merge gate: when a round ends in `awaiting-human` (not via a merge refusal), evaluate once per round, same pending-then-`approveRun(runId, "evaluator")` flow.
6. Deadline runner (`engine/auto-approval-timer.ts`): one timer per pending event, rebuilt at engine start from events of runs still in `awaiting-plan` or `awaiting-human`. At the deadline it re-checks that the run is still in the same state and round, has no cancel event and no open question, then approves. Engine stop clears timers.
7. Undo and must-review: `RunEngine.undoAutoApproval(runId, actor)` writes `auto-undone`, a cancel event and a must-review flag; errors `not-found`, `nothing-pending`. `POST /api/runs/:id/undo-auto-approval` and `POST /api/runs/:id/must-review` ({on}); CLI `factory undo-auto <run-id>` and `factory must-review <run-id> [--off]`. Label check goes through the Backlog adapter.
8. HTTP and web: run detail returns `decisions[].data` and `autoApproval` ({gate, until}); the task page Decisions list gets the auto chip, verdict, confidence and rationale; `PlanActions` and `ReviewActions` show the pending banner with Undo and a must-review toggle; board card and Runs view show a marker. A hand move of the task to the active status, manual approve, send back and abort keep working and cancel the pending approval by changing the run state.
9. Task comment on each auto decision, undo and refusal. Docs: `configuration.md`, `cli.md`, `web-app.md`, `workflow.md`, and `_memory/knowledgeBase/designs/factory-design.md` with rejected alternatives (no undo window; a new run state for the window; skip-plan gate). Note the follow-on tasks (needs-a-plan gate, filterable project activity view) in the design; factory creates them, not this run.
10. Tests: config; evaluator rules at the threshold edge; engine with a fake runner for plan approve with window 0, pending then fire, undo, manual approve during window, refusal, evaluator failure, merge gate, must-review skip, restart rebuilding the timer and not re-evaluating; HTTP routes; CLI; web components.

### Verification plan

### Approach
Run `pnpm -r build`, `pnpm typecheck` and `pnpm test`, then verify on a scratch factoryd with the verify-factory skill (`launch.sh`, `seed-agent-task.sh plain`, `drive.py snap` with `--focus` crops, `drive.py api`, `doctor.sh`, `cleanup.sh`). The scratch `factory.yml` enables the gates with threshold 0.5 and `undoWindowSeconds` 20. Expected live cost: about $0.35 per plain run (run about $0.22, two evaluator calls about $0.05 each); the four live scenarios total about $1.4, inside the $2 allowance.

### Criteria
1. Config parsing, defaults, strict keys, bounds (test, docs.test.ts).
2. Evaluator schema, threshold edge, failure fallback (test).
3. Plan gate: pending approval, fires at the deadline, below-threshold stays waiting with rationale (test; observed live).
4. Merge gate with the fixed human-required rules (test; observed live).
5. Must-review label and flag skip gates, settable from web and API (test; observed).
6. Undo and manual actions during the window win; restart keeps the deadline and does not re-evaluate (test; observed Undo live).
7. Visibility: decision row with auto chip, task comment, board and Runs marker (observed with cropped screenshots plus `-full.png`, API response).
8. Gates off by default and existing approval flows unchanged (test; observed).
9. Docs and design updated (test via docs.test.ts; read).

Edge cases: threshold exactly met, window 0, malformed model output, restart during the window, task moved to In Progress by hand during the window, open question appearing before the deadline, undo after the deadline. Nearby features to re-check: manual plan approval, `factory approve`, send back, abort, merge refusal, run labels.

### Scenarios

1. Plan auto-approval fires after the window
   - One-line spec: An eligible plan shows a pending auto-approval and is approved when the window ends.
   - Steps:
     1. Launch scratch factoryd with autoApprove.plan enabled, threshold 0.5, undoWindowSeconds 20
     2. Seed the plain task and wait for the plan step
     3. Screenshot the task page showing Auto-approval pending with Undo
     4. Wait past the window and observe the run reach implement with an auto-approve-plan decision, actor evaluator
     5. Check the Decisions section chip, verdict, confidence, rationale and the task comment
2. Undo during the window
   - One-line spec: Undo cancels a pending auto-approval and the run waits for a human.
   - Steps:
     1. Seed a task and wait for the pending banner
     2. Click Undo and observe the run stays awaiting-plan
     3. Check an auto-undone decision exists and the run is flagged must-review
     4. Wait past the old deadline and confirm nothing was approved
     5. Approve manually and confirm the run continues
3. Below threshold
   - One-line spec: A verdict under the threshold leaves the run waiting and records why.
   - Steps:
     1. Set threshold 1.0
     2. Seed a task and observe no pending banner
     3. Check the refused evaluation and rationale on the task page
     4. Approve manually
4. Must-review skips gates
   - One-line spec: A label or flag forces human review.
   - Steps:
     1. Add the must-review label before the run parks and observe no evaluation
     2. Toggle the flag on a parked run in the web app and via the API
     3. Remove it and confirm the next run is evaluated
5. Merge gate
   - One-line spec: An eligible awaiting-human run merges after the window; an ineligible one does not.
   - Steps:
     1. Enable autoApprove.merge and run the plain task to awaiting-human
     2. Observe the pending banner, then the merge and an auto-approve-merge decision
     3. Repeat with an open red problem or check-after-merge item and observe it stays awaiting-human with no pending banner
6. Restart during the window
   - One-line spec: A pending auto-approval survives a factoryd restart.
   - Steps:
     1. Wait for a pending banner with a long window
     2. Restart the scratch factoryd with restart --now
     3. Observe the banner still shows the same deadline and the approval fires once
7. Evaluator failure and defaults
   - One-line spec: A broken evaluation falls back to human review, and with no config nothing changes.
   - Steps:
     1. Configure an invalid gate model and observe the run parks awaiting-plan, not blocked, with an auto-refused decision
     2. Launch with the default config and confirm no evaluation step or decision row appears and manual Approve plan works

### Expected methods

- AC 1: test
- AC 2: test
- AC 3: observed
- AC 4: observed
- AC 5: observed
- AC 6: observed
- AC 7: observed
- AC 8: test
- AC 9: read

<!-- factory:end run 128 plan -->
<!-- SECTION:PLAN:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T08:18:54Z

---

executor: factory
run: 128
question: TASK-105 plan: I need 4 decisions before I write the plan. The code settles the rest.

What I found. A planned run parks in `awaiting-plan` (`parkForPlanApproval`, engine.ts:1223). The plan step cannot be skipped today, because it also writes the shoulds, expectedMethods and criteria changes that verify, review and close-out rely on. Plan approval is `RunEngine.approvePlan`, reached from the web, the CLI (`factory approve`) and a hand move of the task to In Progress. Merge approval is `RunEngine.approveRun`, reached from the web and the CLI. It sets `merging`, and the merge is a fast-forward onto base, which cannot be undone from factory. The config file is `factory.yml` (not `.yaml`). There is no existing evaluator, no config and no UI for any of this.

1. Which gates should this task build?
 a) Plan approval and merge approval only. These are the "does this plan need review" and "does this evidence need review before merging" gates. The "does this need a plan" gate becomes a follow-up task. (My recommendation.) Skipping the plan step needs a separate design for where shoulds and expectedMethods come from.
 b) All three, including skipping the plan step when the task is trivial. Much bigger, and touches the shoulds and verify pipeline.
 c) Plan approval only. Merge gate later.

2. How should a decision be reversible? An auto-approved plan runs implement at once, and an auto-approved merge lands on base at once.
 a) Must-review only, before the gate. A task label (default `must-review`) skips every gate, and the web app has a per-run "require human review" toggle. After an auto-approval, "reverse" means the existing Abort for a plan. For a merge it means a normal git revert. The UI shows the decision and says so. (My recommendation. It is simple and has no new waiting state.)
 b) As in a), plus an undo window. After an auto-approval the run waits N minutes (config, default 5) in a new "auto-approved, undo until HH:MM" state with an Undo button that puts it back to awaiting-plan or awaiting-human. This adds a new run state, timers and a restart-recovery path.

3. Should gates be on by default? I recommend off: each gate is disabled until `autoApprove.<gate>.enabled: true` is set in `factory.yml`. Each gate has `prompt` (criteria text), `threshold` (0 to 1) and optional `model` (default: the review model). Auto-approval needs verdict "approve" and confidence >= threshold. Fixed rules that the model cannot override also force a human: any open red problem, any check-after-merge item, a failed or missing verify or review, or the must-review label. OK?

4. Where should the activity show up? I recommend three places: (i) a decision row, kind `auto-approve-plan` or `auto-approve-merge`, with actor `evaluator`, verdict, confidence and rationale, shown in the task page's Decisions section with an "auto" chip; (ii) an "Auto-approved" line in the board card and the Runs view; (iii) a task comment `plan: auto-approved (confidence 0.93): <rationale>`. A refused gate (below threshold) also records its verdict and rationale, so the human sees why it was asked. Add or drop anything?

Costs: each evaluation is one short read-only agent call, roughly $0.02 to $0.10 on the review model. For b) in question 2, or option b) in question 1, I would need to re-plan.

---

author: factory
created: 2026-12-23T08:23:20Z

---

executor: factory
run: 128
reply: 1a 2b 3no 4 i think we may need filterable project-level activity view, but that can be a follow on task to create.

---

author: factory
created: 2026-12-23T08:24:11Z

---

executor: factory
run: 128
plan: waiting for approval

---

author: factory
created: 2026-12-23T08:27:00Z

---

executor: factory
run: 128
plan: approved by web
acceptance criteria proposed to add:
- factory.yml should accept an autoApprove block with plan and merge gates, each with enabled (default false), prompt, threshold between 0 and 1, undoWindowSeconds (default 300, 0 means immediate) and optional model, and reject unknown keys and out-of-range values
- An evaluator should return a verdict, a confidence and a rationale, and a malformed, failed or timed-out evaluation should leave the run waiting for a human without blocking it
- With the plan gate enabled, a verdict of approve at or above the threshold should show a pending auto-approval with a deadline and, when the window ends, approve the plan as actor evaluator; a lower confidence should leave the run in awaiting-plan with the rationale recorded
- With the merge gate enabled, an awaiting-human run should be auto-approved only when the verdict clears the threshold and there is no open red problem, check-after-merge item, open question, or failed or missing verify or review
- A task label (default must-review) or a per-run flag should make every gate require a human, and the flag should be settable from the web app, the API and the CLI
- Undo during the window should cancel the pending approval, record an auto-undone decision and flag the run must-review, and a manual approve, send back or abort during the window should win; a restart should keep the deadline and not evaluate the same gate and round twice
- Each auto-approval, refusal and undo should be recorded as a decision with verdict, confidence and rationale, shown with an auto marker in the task page Decisions section, in a task comment, and on the board card and Runs view
- With no autoApprove config the existing plan and merge approval flows should behave exactly as before
- Docs (configuration, CLI, web app, workflow) and the factory design document should describe the gates and the undo window, with rejected alternatives recorded in the design

---

author: factory
created: 2026-12-23T08:27:03Z

---

executor: factory 741d7bc-dirty
run: 128
starting: implement

---
<!-- COMMENTS:END -->
