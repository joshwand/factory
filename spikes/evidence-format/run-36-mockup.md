# TASK-71.3: Web app: review and approve a plan

Run 36 · factory · branch `factory/TASK-71.3-r1` · 3 commits · 18 files, +722 / -16

> Mockup of the proposed evidence format, filled from run 36's real evidence, diff, plan and
> task. Screenshots are the ones the verify step took with headless Playwright against a
> scratch factoryd (project `vf-demo`, tasks TASK-7 and TASK-8, real haiku plan steps).
> Walkthrough slots that run 36 never captured say so; nothing in them is invented.

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🟡 changed-task notice misses edits made while a plan-step question waits; run view can wait 10 s on Backlog | 🟡 runs waiting on a question are labeled "Ready for review" | 🟡 plan-step question, error messages and "Ready for review" never seen live; engine digest untested | 🟢 memory and design docs updated; test summary paraphrased in notes | 🟡 2 · 🟢 7 |

## Problems

Proposed fixes have not been made. Adopt them in a send-back, or leave them.

### Wrong or missing

🟡 **The changed-task notice misses an edit made while a plan-step question waits** · AC 4: changed-task notice

- Expected: the notice appears whenever the task differs from what the plan agent read.
- Actual: the engine reads the task again each time the plan step runs (`engine.ts:1068`, `runAskableStep`) and hashes that copy when the step finishes (`engine.ts:843`, `taskDigest: taskPlanDigest(s.task)`). If the operator edits the task while a plan-step question waits and then replies, the resumed session gets only the reply text, but the stored digest already includes the edit. The page then shows no notice.
- Comments: found by reading; no test or live run covers it.
- Proposed fix: hash the task as the first plan session read it, and keep that digest across resumes.

🟡 **The run view for an awaiting-plan run can wait up to 10 s on the Backlog CLI** · AC 4: changed-task notice

- Expected: `GET /api/runs/:id` answers as fast as before the change.
- Actual: for an awaiting-plan run, `planDetail` (`api-routes.ts:401`) calls `readTaskDetail`, which runs the Backlog CLI with `TASK_DETAIL_TIMEOUT_MS = 10_000`. The task page fetches run detail again on each live event, so a slow Backlog delays the whole run view.
- Comments: found by reading; not seen in the live runs.
- Proposed fix: fetch `taskChanged` separately from the run detail, so a slow task read delays only the notice.

### Incomplete

🟡 **A run waiting on a question is labeled "Ready for review"** · AC 5: question during the plan step

- Expected: the description asks the board to tell plan approvals from runs ready for merge review; AC 5 asks a plan-step question to show "as for other steps".
- Actual: `stateLabel` maps every `awaiting-human` run to "Ready for review", including runs with an open question in any step, which have no Approve button (`canApprove` needs `openQuestion !== true`). Before this change the chip showed the raw state.
- Comments: AC 3 (board labels) asks for exactly this label, so the wording is met.
- Proposed fix: label runs with `openQuestion: true` as waiting on a question; follow-up task.

### Unobserved or weakly checked

🟡 **No one saw a plan-step question in the real app** · AC 5: question during the plan step

- Expected: the verification plan asked for a live check in Playwright if the scratch agent could ask a question in the plan step, and a test that the board card shows the run as waiting.
- Actual: one TaskPage test, "shows the reply box and no plan actions when the plan step asked a question". Its fixture is an `awaiting-human` run with `steps: []` and `plan: null`, so it never sets up a plan step and would pass without this change. No test covers the board side with an open question.
- Proposed fix: seed a plan-step question in the scratch factoryd and capture the task page and board.

🟡 **The board never showed a plan-waiting run next to a review-ready run** · AC 3: board labels

- Expected: the verification plan's live demo item: "board with a plan-waiting run and a review-ready run apart".
- Actual: the board frame has one run (TASK-7, "Plan to approve"). The TASK-5 card "Seed: waiting for review" sits in Pending Review with no run. "Ready for review" appears only in tests.
- Proposed fix: capture the board with one run in each state.

🟡 **Error messages, the missing-path chip and the "insufficient" verdict were checked only in component tests** · AC 1: plan view; AC 2: plan actions and error codes

- Expected: user-visible text seen in the real app, or the plan's test-only choice accepted.
- Actual: `PlanReview.test.tsx` covers each error code and the chip with quoted assertions (see Coverage). The live runs listed no missing paths and gave only the "none" verdict.
- Comments: the approved verification plan asked only for vitest output for these, so the run did what the plan said.
- Proposed fix: none needed if the plan's choice stands.

🟡 **No test checks that the engine stores the digest** · AC 4: changed-task notice

- Expected: a test that fails if `engine.ts:843` stops saving `taskDigest`.
- Actual: `plan.test.ts` tests `taskPlanDigest` alone and `plan-detail.test.ts` saves its own digest. Removing the engine line would leave every test passing and `taskChanged` always null. Only the live TASK-8 run shows it works (`"taskChanged": true` in `GET-api-runs-2.api.json`).
- Proposed fix: an engine test that a finished plan step stores `taskDigest`.

🟢 **The first full test run's timeouts were not compared with base** · DoD 3: tests pass

- Actual: `verify-pnpm-r-test.log` has 3 `TestTimeoutError` failures at 5000 ms (`merge.test.ts` "merges when the worktree has only untracked files"; `engine.test.ts` "kick() during an active drain is not lost" and "kick() processes a run queued after start"). Both files passed alone (275 tests) and the next full run exited 0.
- Proposed fix: factory reruns them on base.

## Decisions the agent made

These are in the change as built. Overrule any you disagree with.

- 🟡 **The plan disappears from the task page once it is approved** · AC 1: plan view. The plan section shows only while the run is `awaiting-plan`, though the daemon returns `plan` for any run with a finished plan step (Walkthrough, Scenario A step 4).
- 🟡 **The board sets plan approvals apart by label only** · task description: board shows plan runs apart. The Needs you strip and the columns do not group or order them, and there is no way to step from one plan to the next in a batch.
- 🟢 **The digest covers title, description, criteria texts, Definition of Done texts, references and implementation plan** · AC 4: changed-task notice. Ticking a box, status, assignees and comments do not count as a change.
- 🟢 **Abort has no Confirm step, while Approve plan does** · AC 2: plan actions and error codes. This matches the blocked run's Abort.
- 🟢 **A `not-blocked` refusal on Abort shows "The run is no longer waiting for plan approval."** · AC 2: plan actions and error codes.
- 🟢 **Plans show as preformatted text, so markdown is not rendered** · AC 1: plan view.
- 🟢 **For a "none" verdict the page prints a fixed sentence, then the agent's reason in grey** · AC 4: no existing plan message.
- 🟢 **The plan sits in its own "Plan to approve" section, and the Evidence section still says "This run has no evidence yet."** · task description: plan read as evidence.
- 🟢 **The Runs view still prints the raw state.** Not asked for; AC 3 names only the card and the Needs you strip.

---

## Walkthrough

Run 36's verification plan listed checks per criterion, not user scenarios. The scenarios below
are the ones the plan implies.

### Scenario A: Operator approves a plan from the board

*Spec:* the board flags the run as "Plan to approve"; the task page shows the plan; Approve plan asks for confirmation; the run claims the task and moves on to implement.

| Step | Frame |
| --- | --- |
| 1. Operator opens the board | ![board](~/.factory/runs/36/evidence/plan-journey-01-board-needs-you.png) |
| | Needs you (1) lists TASK-7 "Add hello file" with a "Plan to approve" chip. The TASK-7 card in Up Next has the same chip, "step: plan", "run 1 $0.03", and no Approve button. In the strip the chip touches the title with no gap. |
| 2. Operator opens TASK-7 | ![plan view](~/.factory/runs/36/evidence/plan-journey-02-plan-view.png) |
| | State `awaiting-plan`; buttons Approve plan and Abort, no Approve or Retry. The "Plan to approve" section shows "No existing plan. The task had no implementation plan when this plan was made." with the agent's reason under it, the 3-step implementation plan, the verification plan, and under "Context to load first": "The plan lists no context files." with the agent's reason. |
| 3. Operator clicks Approve plan | ![confirm](~/.factory/runs/36/evidence/plan-journey-03-confirm.png) |
| | "Approve this plan? The run then claims the task and starts implementing." with Confirm approve plan, Cancel and Abort. |
| 4. Operator clicks Confirm approve plan | ![approved](~/.factory/runs/36/evidence/plan-journey-04-approved.png) |
| | State `claimed`; "Plan approved. The run moves on to implement." The plan section is gone. Decisions lists `approve-plan` at 11:49:01, "plan approved by web"; step 4 `claim` is running. |
| 5. The run moves on | ![implement](~/.factory/runs/36/evidence/plan-journey-05-after-approval-claimed.png) |
| | Task status In Progress; state `implement`; steps `claim` and `base-sync` done, `implement` running. The factoryd log shows the run blocked 32 s later on "turn limit reached (max turns)", in the haiku implement session. |

### Scenario B: Task changed after the plan; operator aborts

*Spec:* the plan page warns that the task changed; Abort ends the run and the task stays ready.

| Step | Frame |
| --- | --- |
| 1. The task is edited while the plan waits | Real, from `GET-api-runs-2.api.json`: `"taskChanged": true`. The run did not record what the edit was. |
| 2. Operator opens TASK-8 | ![stale plan](~/.factory/runs/36/evidence/plan-stale-01-stale-plan.png) |
| | A boxed notice: "The task changed after this plan was made (title, description, criteria, definition of done, references or implementation plan). Check that the plan still fits before approving." The description reads "Create bye.txt containing the single line bye. Also create a README."; the five plan steps cover bye.txt only. The context list shows `backlog/tasks/task-7 - Add-hello-file.md` and `README.md` with reasons and no "missing" chip. |
| 3. Operator clicks Abort | ![aborted](~/.factory/runs/36/evidence/plan-stale-02-aborted.png) |
| | State `aborted`; "Run aborted. The task stays ready."; task status Up Next; Decisions lists `abort`, "aborted by web". |

### Scenario C: Operator works through plans and merge reviews on the board

*Spec:* plan approvals and merge reviews are told apart on the board.

| Step | Frame |
| --- | --- |
| 1. Board with one run of each kind | **Not observed.** Needed: the board and Needs you strip with an `awaiting-plan` run labeled "Plan to approve" and an `awaiting-human` run labeled "Ready for review". |

### Scenario D: The plan step asks a question

*Spec:* the question shows a reply box on the task page and the run shows as waiting on the board.

| Step | Frame |
| --- | --- |
| 1. Board while the question waits | **Not observed.** Needed: the card and strip for the run, showing its label (see Problems: a run waiting on a question is labeled "Ready for review"). |
| 2. Task page with the question | **Not observed.** Needed: the question, the reply box, and no plan actions. Covered by one TaskPage test whose fixture has no plan step. |
| 3. Operator replies; the plan arrives | **Not observed.** Needed: the plan view after the reply. |

### Scenario E: Plan action refused or failing

*Spec:* each error code shows its message and leaves the buttons usable.

| Step | Frame |
| --- | --- |
| 1. Approve after the run moved on, engine stopping, signed out, factoryd unreachable | **Not observed.** Needed: the message under the buttons for each. `PlanReview.test.tsx` asserts each message text (see Coverage). |

### Scenario F: Plan with missing context or an insufficient existing plan

| Step | Frame |
| --- | --- |
| 1. Plan view with a missing path and an "insufficient" verdict | **Not observed.** Needed: the "missing" chip on a context path and "Existing plan judged insufficient." with its reason. No live run produced either. |

---

## Coverage

Method: **observed** = watched in the real app · **test** = automated test, assertion cited ·
**read** = code or diff read · **none** = not checked.

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| AC 1: plan view shows both plans, verdict and reason, context with missing paths flagged | 🟡 pass, missing-path chip not observed | observed + test | Scenario A step 2; `PlanReview.test.tsx` "shows both plans, the verdict with its reason and the context list with the missing path flagged": `expect(items[1]!.querySelector(".chip-missing")!.textContent).toBe("missing")` | checked; chip test only |
| AC 2: Approve plan with Confirm, Abort, outcome and each error code; no merge Approve | 🟡 pass, error messages not observed | observed + test | Scenario A steps 3 and 4, Scenario B step 3; "a failed %s shows the message for %j and leaves the buttons usable": `expect(container.querySelector("[role=alert]")!.textContent).toBe(message)` for not-awaiting-plan, not-blocked, not-found, stopping, 401, unreachable, 500 | checked |
| AC 3: board card and Needs you strip say "Plan to approve"; awaiting-human keeps "Ready for review" | 🟡 pass, "Ready for review" not observed | observed + test | Scenario A step 1; `lib.test.ts`: `expect(stateLabel("awaiting-human")).toBe("Ready for review")`; `awaiting-plan` was in `NEEDS_HUMAN_STATES` at base | label misleading for question runs |
| AC 4: no-existing-plan message; changed-task notice | 🟡 pass, notice can miss edits made during a question | observed + test | Scenario A step 2, Scenario B step 2; `plan-detail.test.ts` "says the task changed when a field the plan depends on changed": `expect((await getRun()).plan.taskChanged).toBe(true)` | bug: digest after a question; engine line untested |
| AC 5: plan-step question shows the reply box on the plan page and the board | 🟡 pass, not observed in the real app | test | "shows the reply box and no plan actions when the plan step asked a question": `expect(container.querySelector("textarea")).not.toBeNull()`; fixture has no plan step | test never sets up a plan step |
| AC 6: live demo with screenshots of plan view, approval and the run moving on | 🟢 pass | observed | Scenario A steps 1 to 5 | checked |
| DoD 1: systemArchitecture.md and repoStructure.md reconciled | 🟢 pass | read | `systemArchitecture.md:91-108` at `343f174`, "**Plan view** (TASK-71.3, decision-1): the plan step saves `taskDigest` with its output…"; `repoStructure.md:66` adds "`PlanReview.tsx` (plan view and Approve plan or Abort for an awaiting-plan run)" | checked |
| DoD 2: factory-design.md reconciled | 🟢 pass | read | `factory-design.md:277-279` at `343f174`, "(built, TASK-71.3: plan, verdict, context list with missing paths flagged, and a notice when the task changed after the plan was made…)"; noted in the task's implementation notes | checked |
| DoD 3: narrow tests and full `pnpm -r test` pass; summary line in task notes | 🟢 pass, summary paraphrased | test | `pnpm-r-test-final.log`: "Tests 247 passed (247)", "Tests 669 passed \| 3 skipped (672)", "Tests 217 passed (217)", `exit 0`; notes say "web 247 tests, core 669 passed (3 skipped), daemon 217" | summary lines not pasted |
| Description: operator reads the plan on the task page before approving | 🟢 pass | observed | Scenario A step 2 | |
| Description: board shows plan runs apart from merge-ready runs, for a batch of plans | 🟡 pass by label, not observed side by side | observed + test | Scenario A step 1; Needs you test: `toEqual(["Plan to approve", "Ready for review", "blocked"])` | not checked |
| Plan edge case: plan stored before the digest existed | 🟢 pass | test | "does not claim a change when the task cannot be read or the plan has no digest": `expect((await getRun()).plan.taskChanged).toBeNull()` | |
| Plan edge case: task unreadable | 🟢 pass | test | same test, `toBeNull()` | |
| Plan edge case: empty context list with its reason | 🟢 pass | observed + test | Scenario A step 2; "shows the reason an empty context list gives" | |
| Plan edge case: plan text renders as text, not HTML | 🟢 pass | test | `expect(container.querySelector(".plan-text b")).toBeNull()` | checked |
| Plan edge case: Approve after the run moved on | 🟡 pass, not observed | test | not-awaiting-plan case of "a failed %s shows the message…" | |
| Plan edge case: engine stopping, expired session, unreachable | 🟡 pass, not observed | test | stopping, 401 and no-status cases of the same test | |
| Plan edge case: no Retry for awaiting-plan | 🟢 pass | observed + test | `plan-journey.log`: "PASS buttons - ['Approve plan', 'Abort', 'Copy path']"; TaskPage test `expect(labels()).not.toContain("Retry")` | |
| Regressions: blocked Abort and Retry, Approve, reply form, Runs view, done-run pages | 🟢 pass | test | existing tests pass in `pnpm-r-test-final.log` | |
| Full test rerun `pnpm -r test` | 🟢 pass; first run had 3 timeouts | test | `verify-pnpm-r-test.log` 3 `TestTimeoutError`; `verify-core-rerun.log` "Tests 275 passed (275)"; final `exit 0`; not checked on base | |
| Build and typecheck | 🟢 pass | test | `typecheck-build.log`: all packages "Done" | |
| Scratch cleanup, user's factoryd untouched | 🟢 pass | read | scratch factoryd on port 4900 stopped, scratch root removed, worktree clean | |

<details>
<summary>Verifier and reviewer narrative, steps and cost, files</summary>

(The current evidence.md's write-up, review sections, factory captures and file list go here,
collapsed.)

| Step | Duration | Cost |
| --- | --- | --- |
| claim | 0.3 s | - |
| worktree | 1.0 s | - |
| prepare | 3.7 s | - |
| implement | 342.8 s | $1.0587 |
| sync | 0.0 s | - |
| verify | 403.2 s | $0.5025 |
| review | 89.6 s | $0.7562 |

</details>
