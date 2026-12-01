---
id: TASK-34
title: 'Implement prompt: verification plan before coding'
status: Done
assignee:
  - '@factory'
created_date: '2026-11-29T02:31:53Z'
updated_date: '2026-12-01T23:06:01Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-26
  - TASK-33
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verification depends on the task, so most checks cannot be a fixed list in factory.yml. The implementer writes a verification plan before it codes, so the work is judged against a plan made before the code existed, and the task keeps the plan of record as Backlog.md expects (design section 8.1). This is prompt guidance plus one summary field, not a separate step.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The implement prompt asks for a verification plan before coding: how each acceptance criterion and DoD item will be shown, expected edge cases, nearby features to re-check, and the evidence each check should produce
- [x] #2 The plan is returned in the implement summary and factory writes it into the task Implementation Plan field
- [x] #3 The prompt tells the agent to ask the operator before coding when the plan involves a material product, architecture or workflow decision
- [x] #4 Demonstrated on one live run with the plan visible in the task
- [x] #5 The implementer saves the output of the checks it ran (tests, lint, type check) to the run's evidence folder and lists them in its summary
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 6479166f-718e-49ab-99c9-4583a6de06c4:
Changed: The implement prompt now tells the agent to write a verification plan before any code. The plan covers how each acceptance criterion and DoD item will be shown, the edge cases it expects, the nearby features to re-check, and the evidence each check should produce. For a material product, architecture or workflow decision, the prompt tells the agent to call `ask_operator` before coding.

The prompt also gives the agent the run's evidence folder, `<factory home>/runs/<run id>/evidence`. Factory creates the folder before the step. The prompt tells the agent to save check output (tests, lint, type check) there from the shell, e.g. `| tee`, because the guard denies file tools outside the worktree.

The structured summary has two new fields: `verificationPlan` and `evidence` (the saved files, one per line, each with what it shows). When a session ends, factory replaces the task's Implementation Plan with `verificationPlan` through a new `setPlan` adapter method, which runs `backlog task edit --plan`. An empty plan is not written, and a failed plan write is logged but does not block the run. The notes block gains an `Evidence:` line.

`EVIDENCE_DIR` moved into core, and the daemon's evidence route now imports it. I updated `systemArchitecture.md` and design section 8.1 to match. No change is needed to `repoStructure.md`: there are no new modules or packages.
Verified: `pnpm -r typecheck` is clean for core, daemon and web.

New and updated engine tests check the prompt wording for each plan element, the ask-operator instruction and the evidence path. They also check that the evidence folder is created, that `setPlan` is called with the plan, that an empty plan is skipped, and that a failed plan write does not block the run. The adapter integration test runs the real `backlog` CLI and checks that `--plan` replaces the Implementation Plan.

Full `pnpm -r test` result per package:
- core: Tests 197 passed | 2 skipped (199); Test Files 19 passed | 1 skipped (20)
- daemon: Tests 106 passed (106); Test Files 14 passed (14)
- web: passed, but I only saw the tail of its output, so I don't have its pass count.

Committed as 79c9376 on the current branch.
Left: Acceptance criterion 4 (demonstrate on one live run with the plan visible in the task) is not done. It needs a real factory run on a task, and I can't start one from inside this run. After that, check that the task's Implementation Plan holds the plan and that the evidence folder holds the check output.

This run's own check output is not in an evidence folder, because the folder path was not part of this run's prompt. The full-suite totals above are the record of the final test run, for the task notes. The agent's evidence-saving depends on the model following the prompt, as the guard does not enforce it. If a live run shows it skipping the evidence, the next step is a hard check, such as the driver (the project's verification session) confirming the folder is non-empty.

Session 6479166f-718e-49ab-99c9-4583a6de06c4:
Changed: All five send-back items are fixed, on the same branch (commits c098499 and df5021e).

1. **Existing plan:** the implement prompt now shows the task's plan under "Existing implementation plan" and tells the agent to build on it. At the end of a step, factory re-reads the task and stores the existing plan followed by the run's plan under `## Run <id> verification plan`. If the task has no plan, only the new plan is stored. Text already in the field is not added again. This is the new `mergeImplementationPlan` function.
2. **Plan-level question:** the prompt tells the agent to put the draft plan, or the part the decision affects, in the `ask_operator` question text. It says the operator sees only the question, because an asked step records no plan.
3. **Plan before coding:** the agent must save `verification-plan.md` to the evidence folder, written as a future-tense plan with no results, before it edits any file. The prompt says not to rewrite that file afterwards. The summary's `verificationPlan` is described as the final version, with later changes marked as changes.
4. **Evidence symlink:** new `trustedEvidenceRoot` in the daemon. It refuses an evidence folder that is a symlink, and one whose real path differs from the path computed from the factory home and run id. That also covers a symlinked folder above it. Both evidence routes use it: the listing returns `[]` and a file request returns 404.
5. **Tests added:**
   - an asked step writes no plan and no notes;
   - a step resumed after a reply writes the plan exactly once;
   - a held plan write replays in order, run against the real `backlog` CLI (`set-plan`, `append-notes`, `set-plan`);
   - a task with an existing plan, both the prompt heading and the stored merge;
   - the "already stored" skip;
   - both symlink cases in the daemon routes.

   I also updated `systemArchitecture.md`.
Verified: I rebuilt, ran `pnpm -r typecheck` with no errors, and ran the full `pnpm -r test` once at the end. Test summary lines:
- web: Test Files 12 passed (12); Tests 150 passed (150)
- core: Test Files 19 passed | 1 skipped (20); Tests 202 passed | 2 skipped (204)
- daemon: Test Files 14 passed (14); Tests 108 passed (108)

Evidence files saved: none. This run's prompt did not give me an evidence folder path, so no check output is saved. The summary lines above are the only record of the test runs.
Left: Acceptance criterion 4 (demonstrate on one live run with the plan visible in the task) is still open. It needs a real factory run after this merge, and I can't start one from here. On that run, check three things:
- the task's Implementation Plan holds an earlier plan plus the run's plan;
- `verification-plan.md` appears in the evidence list and was written before the code;
- the agent actually saves its check output to the evidence folder.

The guard does not enforce the file-saving; it relies on the prompt. If a live run skips it, the next step is a hard check, such as the driver (the project's verification session) confirming the folder holds `verification-plan.md` and the check logs.

Review record: factory run 2 built this (commit 79c9376), one send-back through the reply path (c098499, df5021e), then the user chose hand fixes on branch task-34 (6b0b931 to aca4541). Evidence bundle with three independent reviews and live runs: <factory home>/runs/2/evidence/evidence.md (shown on this task's page). Approved by the user 2026-12-01; merged into main as e5ee019. Full run on main after the merge: web Tests 152 passed (152); core Tests 230 passed / 2 skipped (232); daemon Tests 113 passed (113). AC3 (ask before coding on a material decision) is in the prompt and tested by wording; no live run needed to ask.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-01T21:38:23Z

---

executor: factory dc1364f
run: 2
starting: worktree

---

author: factory
created: 2026-12-01T22:03:41Z

---

executor: factory
run: 2
reply: This is a review send-back of your TASK-34 work, not an answer to a question you asked (factory has no send-back step yet, so it arrives through the reply path). Keep working on the same branch and commit when done.

An independent review found these problems. Fix each one and add tests for it:

1. An existing Implementation Plan is never shown to you and gets replaced. buildImplementPrompt leaves out task.implementationPlan, and setPlan replaces the field. A plan the operator records before a run, or an earlier run's plan on a second run, is lost. Include the existing plan in the implement prompt under its own heading, tell the agent to build on it, and keep earlier plan text instead of discarding it. Test with a task that already has a plan.

2. A plan-level question reaches the operator without the plan. The prompt tells the agent to call ask_operator before coding on a material decision, but an asked step writes no plan, so the operator cannot judge the question. Tell the agent to include the draft plan (or the relevant part) in the question text.

3. The recorded plan cannot show what was planned before coding: the summary asks for the plan "updated if the work changed it", and a live run produced a plan in the past tense with results. Have the agent save its plan to verification-plan.md in the run's evidence folder before it writes any code, and keep the summary's plan as the final version. Say in the prompt that the saved file must not be rewritten afterwards.

4. The agent can replace its evidence folder with a symlink through the shell (for example to the home folder), and the evidence routes would then list and serve what it points at. In the daemon's evidence routes, refuse an evidence root that is a symlink, or whose real path differs from the path factory computes from the factory home and run id. Test it.

5. Missing tests: an asked step writes no plan; a step resumed after a reply writes the plan exactly once; a held plan write (main checkout off its base branch) replays in order.

Also: your notes should list every evidence file you save, and give the test summary line for every package (web, core, daemon).

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The implement prompt asks for a verification plan before coding (how each acceptance criterion and DoD item will be shown, edge cases, nearby features, evidence per check), saved first to verification-plan.md in the run's evidence folder; a plan-level decision goes to the operator through ask_operator with the draft plan. The summary's plan is merged into the task's Implementation Plan under '## Run <id> verification plan' with an end marker, at apply time and inside each lock retry, keeping the operator's text and other runs' sections. Check output is saved to the evidence folder and listed in the notes, with a 'Plan file:' line saying whether the plan predates the first commit. Evidence routes refuse a folder replaced by a link. Built by factory run 2 with one send-back; remaining review findings fixed by hand; three Opus reviews; live runs on a scratch repo. Follow-ups: the session runner's turn counting (filed separately); nothing enforces that the agent saves evidence or writes the plan before coding, only reports it.
<!-- SECTION:FINAL_SUMMARY:END -->
