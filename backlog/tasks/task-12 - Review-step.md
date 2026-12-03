---
id: TASK-12
title: Review step
status: Done
assignee:
  - '@factory'
created_date: '2026-11-28T06:37:52Z'
updated_date: '2026-12-03T05:50:11Z'
labels:
  - m2
  - review
dependencies:
  - TASK-26
  - TASK-34
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 500
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every change gets an adversarial review by a different model before a human sees it (design section 6, existing workflow step 3).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Reviewer session gets the task, the verification plan, the diff against base and verify results, and returns a markdown review plus one flag saying whether anything in it blocks merging
- [x] #2 Reviewer model differs from the implementer model; config that sets them equal is rejected
- [x] #3 The reviewer cannot modify the worktree (enforced by tool restrictions, checked by test)
- [x] #4 The review is stored on the run and summarised in task notes
- [x] #5 Reviewer sessions are restricted with the SDK tools option to read-only tools, with the diff passed in the prompt; an opt-in live test shows a write attempt fails
- [x] #6 The reviewer checks the project's CLAUDE.md/AGENTS.md and the task's DoD against the diff, calls out changes the task did not ask for, and notes what the plan missed
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 14 verification plan

### Verification plan (TASK-12 review step)

#### Acceptance criteria
1. Prompt and output (AC1): unit test of `buildReviewPrompt` asserts the task, the verification plan, the diff against base and the verify results are present. Engine test with a fake runner asserts the review step's prompt carries them and that the stored step output is `{review, blocking, summary}`. Evidence: vitest output.
2. Different models (AC2): config schema tests reject `implement` equal to `review` (global and per project, case and whitespace differences) with a message naming both fields, and accept differing models. Engine test: equal models that bypass config still block the run before a session starts.
3. Read-only (AC3): test asserts the runner input for the review step has `tools` equal to the read-only list (Read, Grep, Glob), contains no Bash/Edit/Write/NotebookEdit/Task, and no MCP servers (so no `ask_operator`). An existing `SdkSessionRunner.buildOptions` test shows `tools` reaches the SDK options.
4. Stored and summarised (AC4): engine test asserts the review output is saved on the review step row, a notes entry with the flag and summary is appended to the task, and the run continues to evidence.
5. Live (AC5): an opt-in live test (FACTORY_LIVE_TESTS=1) runs a haiku session with the review tools, asks it to write a file, and asserts the file does not exist and that any attempt with a non-review tool returned an error. Skipped by default.
6. Prompt content (AC6): prompt test asserts the instructions name CLAUDE.md/AGENTS.md, the task's definition of done, unrequested changes, and what the plan missed.

#### Definition of done
1. Re-read systemArchitecture.md and repoStructure.md; update both for the review step and new files.
2. Update factory-design.md section 6 where the implementation deviates (reviewer without questions, summary field, equality check).
3. Run the narrowest tests (config, prompt, engine, runner), then `pnpm -r test` once at the end plus typecheck; save logs.

#### Edge cases
Review step already done on resume (not rerun); interrupted review step reruns with a note; review session failure, limit hit, or missing/invalid structured output blocks the run; empty diff; very large diff (capped like verify); budget spent before review; worktree changed during review blocks the run; verify report missing or invalid.

#### Regression checks
Existing engine tests for implement/verify/evidence flows (runs now pass through review; fixtures updated), abort and retry, restart resume of the new `review` run state, config loader tests, daemon engine-host tests, web tests, typecheck of all packages.

#### Changes to the plan while working
- The AC3 check for `tools` reaching the SDK options reused an existing sdk-runner test instead of a new one.
- The live test asserts that a write attempt fails (an error tool result) instead of asserting no attempt happens, because the model does try Write.
- The daemon `engine-host.test.ts` fake runner needed a canned review result, which the original plan did not list.
- The equal-models engine test builds `RunEngine` directly, because the config schema now rejects equal models before the engine sees them.

<!-- factory:end run 14 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 1583d72f-bbf3-45e5-98f7-f3f9efb8f8fd:
Changed: Added a review step to the run engine, between verify and evidence. It runs a session on the review model with only Read, Grep and Glob, no MCP servers (so no ask_operator) and no guard hook. Its prompt has the task, the verification plan, the diff against base (capped), the verify results, and instructions to check CLAUDE.md/AGENTS.md and the DoD, call out unrequested changes, note what the plan missed, and look for bugs. The result is {review (markdown), blocking (bool), summary}. It is saved on the review step row, and a line "Review of run N by <model>: blocks merging | nothing blocks merging" plus the summary is appended to task notes. After the session the worktree is compared with the verify baseline. A changed worktree, a failed or limit-hit session, or a missing or invalid review blocks the run. A finished review is never rerun; an interrupted one reruns with a note, up to 3 attempts. Config now rejects models.review equal to models.implement (trimmed, case-insensitive), globally and per project, and the engine re-checks before the session. New files and edits: core engine/review.ts, constants (REVIEW_TOOLS, review run state and role, resumable states), engine.ts, config/schema.ts. I also added an opt-in live test, updated the daemon test fake runner, and updated systemArchitecture.md, repoStructure.md and factory-design.md section 6. Nothing reads the blocking flag yet, because the fix loop is a later task. Committed as ab53a9f.
Verified: Final `pnpm -r test` (log in evidence): web 184 passed; core 30 files passed, 473 passed | 3 skipped; daemon 19 files, 164 passed. `pnpm -r typecheck` ran with 0 "error TS" lines. Narrow runs of core config, engine and runner passed first (294 passed | 2 skipped). New tests cover: the prompt contents (AC1 and AC6); equal models rejected in config (AC2); read-only tools and no MCP servers on the runner input (AC3); the review saved on the step with a notes summary and the flag (AC4); and the edge cases (worktree write blocked, invalid or failed review blocked, no rerun of a finished review, interrupted rerun with a note, equal models bypassing config blocked). That `tools` reaches SDK options was already covered by an existing sdk-runner test. Live test (AC5), run once with FACTORY_LIVE_TESTS=1 on haiku: the model tried Write, the tool call returned an error, and planted.txt was not created. The first live run failed because my assertion was wrong (it asserted no write attempt at all, but the model did attempt one); I changed it to assert the attempt fails, then it passed. A full-suite run in the background, before I fixed the daemon test fake, showed 3 daemon failures; the final run has none. Not verified: a real end-to-end run through factoryd with a live reviewer model (only the runner-level live test and the fake-runner engine tests), and the web app does not display the review yet.
Left: 1) The fix loop that acts on `blocking` (a later task). 2) The run page and evidence.md do not show the review yet; it is only on the step row and in the task notes. 3) Model equality is by name only: an alias like `opus` and its full model id are treated as different. 4) The `summary` field is an addition to the "markdown review plus one flag" in AC1; I recorded it in the design doc. 5) The review step has no live test with a real reviewer producing structured output through the restricted tools list; the live test checks only that writes fail.
Evidence: verification-plan.md: the plan saved before coding.
core-narrow-tests.log: typecheck plus vitest for core config, engine and runner after the change (294 passed, 2 skipped).
live-review-readonly.log: opt-in live haiku session restricted to Read/Grep/Glob; its Write attempt returned an error and planted.txt does not exist.
full-test.log: final `pnpm -r test` across web, core and daemon, all passing.
typecheck.log: final `pnpm -r typecheck`, no errors.
Plan file: saved before the first commit

Evidence for run 14: 12 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-12?run=14
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-02T07:47:37Z

---

executor: factory f2644ba
run: 10
starting: worktree

---

author: factory
created: 2026-12-02T07:55:03Z

---

executor: factory
run: 10
blocked: implement
reason: factory turn limit reached

---

author: factory
created: 2026-12-03T01:17:21Z

---

executor: factory
run: 10
aborted by: web
retry: run 2 queued

---

author: factory
created: 2026-12-03T01:17:21Z

---

executor: factory 67b6130-dirty
run: 14
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added a review step between verify and evidence: a read-only reviewer session (Read, Grep, Glob, no MCP servers) on a model that config requires to differ from the implementer. It gets the task, verification plan, capped diff and verify results, and returns a markdown review, a blocking flag and a summary, stored on the step row and summarised in task notes. Reviewed by Josh; merged run 14 (branch factory/TASK-12-r2) as a0c86ff. pnpm -r test after merging to main: web 185 passed; core 477 passed | 3 skipped; daemon 165 passed. pnpm -r typecheck clean. Follow-ups already noted: nothing acts on the blocking flag until the fix loop (TASK-13); the web app does not display the review yet; model equality compares names only, so an alias and its full ID count as different.
<!-- SECTION:FINAL_SUMMARY:END -->
