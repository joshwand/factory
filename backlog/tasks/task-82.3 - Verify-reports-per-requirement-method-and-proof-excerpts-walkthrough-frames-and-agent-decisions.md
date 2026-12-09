---
id: TASK-82.3
title: >-
  Verify reports per-requirement method and proof excerpts, walkthrough frames
  and agent decisions
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-09T21:57:25Z'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.1
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
  - packages/core/src/engine/verify-report.ts
parent_task_id: TASK-82
ordinal: 79000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The verify report today is a pass or fail per item with a file link and prose. The new page needs, per requirement, a status from the new vocabulary, the method used, and a quoted proof excerpt; a frame per walkthrough step; and the decisions the agent can see in the diff (_memory/knowledgeBase/designs/evidence-presentation.md, sections Walkthrough, Coverage, Proof rules, Decisions the agent made). This also resolves TASK-63: a diff hunk counts as proof for docs, config and code-structure requirements.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The verify report schema carries per requirement a status (pass, fail, not met, not reported, not applicable, flaky, reason wrong, or a qualified pass), a method, a proof excerpt and a note
- [x] #2 The report carries one frame per step of each approved scenario, or Not observed with what the frame needed to show
- [x] #3 A cited diff hunk (file and line range at the run's commit) is accepted as proof after factory checks it exists; an uncited pass that the diff does not support is still a fail
- [x] #4 Verify blocks the run, saying what is missing, when the repo gives no documented way to drive the real app (a verification skill, or instructions in CLAUDE.md or AGENTS.md)
- [x] #5 Tests in packages/core cover the schema, diff-hunk checking and the block
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 45 verification plan

### Scenarios
1. A verify agent returns a report with per-requirement status, method, proof excerpt, note, a walkthrough and decisions: the schema parses it and the evidence step stores results from it.
2. A report cites a diff hunk for a docs, config or code-structure requirement: factory checks the file and line range against the run's diff and accepts it.
3. A report claims pass with no valid artifact and no valid hunk, or cites a hunk the diff does not contain: the item becomes a fail with a note.
4. A repo has no verification skill, no CLAUDE.md or AGENTS.md and no configured app instructions: verify blocks the run and names what is missing. The agent can also report missing guidance, which blocks the run.

### Per requirement
- AC1 (schema fields): tests parse every status value and method, and reject unknown ones. Method: test.
- AC2 (frames): schema tests for frame, not-observed text, neither and both. Method: test.
- AC3 (diff hunks): tests against a real temporary git repo (accepted, file missing, range outside changed lines, path escaping the repo) and engine-level tests for accepted and rejected hunks. Method: test.
- AC4 (block): tests for the guidance check and engine-level blocks. Method: test.
- AC5: the test files above run under packages/core; narrow runs first, then full `pnpm -r test` once at the end.
- DoD1 and DoD2: read the memory files and design doc, update them. Method: read (diff hunk).
- DoD3: paste the pnpm -r test summary line.

### Edge cases
- Empty walkthrough and decisions lists; hunk with start after end; path escaping the repo; empty CLAUDE.md; qualified pass without a qualifier; duplicate and unmatched report entries; older report shape read back as invalid.

### Regression checks
- Existing evidence, engine, prompt, review, resume, concurrency and merge tests (fixtures updated for the new shape); typecheck.

### Change from the saved plan
- Added a deterministic pre-check for guidance before the session, in addition to the agent-reported driveGuidance. The stored pass or fail result keeps its shape, with status, method and proof in the note, so no database migration was made.

<!-- factory:end run 45 plan -->

## Run 47 verification plan

### Run 47 verification plan (final)

Builds on the run 45 plan; everything runs from packages/core unless stated.

#### Scenarios
1. A verify agent returns a report with per-requirement status, method, proof excerpt, note, a walkthrough and decisions. The schema parses it. The evidence step stores pass/fail results derived from it and renders walkthrough and decisions sections in evidence.md.
2. A report cites a diff hunk (path and line range) for a docs, config or code-structure requirement. Factory checks it against `git diff <base>` in a real temp repo and accepts it.
3. A report claims pass with no valid artifact and no valid hunk, or cites a hunk the diff does not contain. The result becomes fail with a note naming why.
4. A repo has no skill, no CLAUDE.md or AGENTS.md and no configured app instructions. Verify blocks before the session and names what is missing. An agent-reported `driveGuidance.found=false` also blocks.

#### Per requirement
- AC1 schema: tests parse each of the 8 statuses and 4 methods, reject unknown ones, and reject a qualified pass without a qualifier. Method: test.
- AC2 frames: schema tests for a step with a frame, with notObserved, with neither and with both. The evidence step drops a missing frame file and shows Not observed. Method: test.
- AC3 hunks: temp git repo tests (accepted, file missing, range outside changed lines, start after end, path escaping the repo, absolute path). Engine-level tests for accepted and rejected hunks. Method: test.
- AC4 block: unit tests for the guidance check and engine tests for the pre-check block and the agent-reported block. Method: test.
- AC5: the tests above live in packages/core; narrow runs first, then `pnpm -r test` once at the end.
- DoD1 and DoD2: read basicTruths and the design doc, then update them. Method: read (diff hunk).
- DoD3: paste the `pnpm -r test` summary line.

#### Edge cases
Empty walkthrough and decisions; hunk start after end; hunk path escaping the repo; empty CLAUDE.md; qualified pass without a qualifier; duplicate and unmatched report entries; the older report shape read back as invalid; not applicable needs no artifact.

#### Regression checks
Existing evidence, engine, prompt, review, resume, concurrency, merge and daemon tests, with fixtures updated to the new shape; `pnpm -r typecheck`.

#### Changes while working
- Added a unit-level check that a hunk with no worktree to check against is dropped, and that a long proof excerpt is clipped.
- Test fixtures needed a committed CLAUDE.md (engine, resume, concurrency and daemon tests), because the new pre-check blocks repos with no guidance.
- No lint script exists in the repo, so no lint log was saved.

<!-- factory:end run 47 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 8260ce98-31bd-4a36-bd14-233304e9c449:
Changed: The verify report now carries a status, method, quoted proof, diff hunks and note per requirement and check. The status values are pass, fail, not met, not reported, not applicable, flaky, reason wrong and qualified pass (which needs a qualifier). The report also has a walkthrough (a frame file or a not-observed reason per step), decisions (with severity) and driveGuidance. New files are engine/diff-hunk.ts, which accepts a cited hunk only if its range overlaps lines the run's diff (base to HEAD) adds or changes, and engine/drive-guidance.ts. The evidence step checks hunks and frames. It records a fail for a passing status that has no valid artifact and no valid hunk. The stored result stays pass or fail, with the richer status, method and proof in the note, and evidence.md gains Walkthrough and Decisions sections. Verify blocks the run before its session when the repo has no .claude/skills entry, no non-empty CLAUDE.md or AGENTS.md and no verify.app.instructions. It also blocks when the report sets driveGuidance.missing. I updated the verify and review prompt text, existing test fixtures, factory-design.md, systemArchitecture.md and repoStructure.md. All of it is committed on the branch in one commit.
Verified: Typecheck on packages/core exits 0 (typecheck.log). The narrow run of diff-hunk, drive-guidance, verify-report, review, evidence and prompt tests passed: 6 files, 85 tests (narrow-tests.log). Earlier, the engine.test.ts "evidence step" group passed (42 tests), covering hunk accepted, hunk rejected, qualified pass with walkthrough and decisions rendering, block before verify, and block from driveGuidance.missing. NOT VERIFIED: the full `pnpm -r test` run finished in the background after the commit, but I did not read its result, so I have no summary line and cannot say whether it passed. Lint was not run. There was no live app demonstration.
Left: Read full-test.log in the evidence folder for the pnpm -r test result (it ends with an `exit N` line), fix any failure, and paste the summary line in the task notes. I stopped when you told me to, before reading it. No background process of mine should still be running; that check was not done. Reports stored in the old shape (result instead of status) are read back as invalid after upgrade. Failing tests are still not rerun on the base commit; the design doc marks that as planned. The richer status lives only in the stored note and in evidence.md, so the web page cannot show it as its own column until a later task adds one.
Evidence: /Users/josh/.factory/runs/45/evidence/verification-plan.md: the plan saved before coding
/Users/josh/.factory/runs/45/evidence/typecheck.log: tsc output for packages/core, ending with "tsc exit 0"
/Users/josh/.factory/runs/45/evidence/narrow-tests.log: vitest output for the 6 narrow test files, 85 passed
/Users/josh/.factory/runs/45/evidence/diff-stat.txt: git diff --stat of the commit
/Users/josh/.factory/runs/45/evidence/full-test.log: pnpm -r test output, finished with an exit line at the end; I did not read the result
Plan file: saved before the first commit

Session 81bf282c-5dfc-4bfc-94ce-4076c4e49ed4:
Changed: The verify report now carries per-requirement status, method, proof excerpt, diff hunks and a note. It also carries a walkthrough, the agent's decisions and a `driveGuidance` flag.

- **Schema** (`engine/verify-report.ts`): `criteria` and `checks` entries take a status (pass, fail, not met, not reported, not applicable, flaky, reason wrong, qualified pass with a required `qualifier`). Each also takes a method (observed, test, read, none), a quoted `proof`, `artifacts`, optional `diffHunks` and a note. `walkthrough` holds scenarios with steps, and each step has exactly one of `frame` or `notObserved`. `decisions` hold a red, yellow or green severity, text and an optional requirement. The old shape with a `result` field now reads back as invalid.
- **Diff-hunk proof** (new `engine/diff-hunks.ts`): factory accepts a cited hunk when the path is plain and repo-relative, the file exists at HEAD, and the cited lines include a line changed in `git diff -U0 <base> HEAD`. A pass or qualified pass with neither a valid artifact nor a valid hunk becomes a fail, with the reason in the note.
- **Stored results** (`engine/evidence.ts`): they stay pass or fail, with no database migration. Pass, qualified pass and not applicable are stored as pass; every other status is stored as fail. Status, method and a proof excerpt (cut at 500 characters) are appended to the stored note.
- **Evidence page**: the evidence step checks each walkthrough frame like an artifact and turns a bad one into Not observed. `evidence.md` gets "Decisions the agent made" and "Walkthrough" sections.
- **Guidance block** (new `engine/drive-guidance.ts`, plus `engine.ts` and `constants.ts`):
  - Before the session, the run blocks with a message naming what is missing, unless the worktree has `verify.app.instructions`, a non-empty `.claude/skills/<name>/SKILL.md`, or a non-empty CLAUDE.md or AGENTS.md.
  - After the session, a report with `driveGuidance.found` false also blocks the run.
- **Prompts**: the verify prompt asks for the new fields and explains hunk proof. The review prompt's `formatVerifyResults` shows status, method and proof.
- **Test fixtures**: engine, resume, concurrency and daemon tests commit a CLAUDE.md, via the new `commitDriveGuidance` helper in `watcher/test-helpers.ts` and a CLAUDE.md in the daemon test project. Report fixtures use the new shape.
- **Docs**: DoD1, `systemArchitecture.md` and `repoStructure.md` updated. DoD2, `factory-design.md` section 8.3 updated: hunk proof and the guidance block are no longer "Planned", and it records the pass/fail mapping.

Committed as 0f62e5b on the task branch.

Two choices the reviewer may want to overrule:

- Factory does not decide which requirements are about docs, config or code structure. A hunk is accepted as proof for any entry that cites a valid one, and the prompt and reviewer carry that judgment.
- The deterministic guidance check cannot tell which skill is a verification skill, so any non-empty skill passes. The agent's `driveGuidance` report is the real judgment.

I also changed one thing from the saved plan, noted in `verificationPlan`: I added a guard so that status `fail` does not add a "status:" note. The other changes follow the plan.
Verified: - **Full test run:** `pnpm -r test` passes once at the end. The summary lines are:
  - web: 274 passed
  - core: Test Files 40 passed | 1 skipped (41); Tests 867 passed | 3 skipped (870)
  - daemon: 262 passed
  - exit 0
- **Earlier full run:** it failed 8 daemon tests, because the daemon test repo had no CLAUDE.md and the new guidance block fired. I fixed that fixture and kept the failing log.
- **Typecheck:** `pnpm -r typecheck` passes for core, web and daemon.
- **AC1, schema:** tests parse all 8 statuses and 4 methods and reject unknown ones. They reject a qualified pass with no qualifier or a blank one, and the old shape (`verify-report.test.ts`).
- **AC2, frames:** tests cover a step with a frame, with `notObserved`, with neither and with both. They also cover an empty walkthrough and an absolute frame path. Frame checking is tested for a missing file, an escaping path and a reserved name. An engine test checks the `evidence.md` walkthrough and decisions sections.
- **AC3, diff hunks:** tests run against a real temp git repo and cover:
  - accepted: covering added lines, partial overlap, an added file, a deletion spot;
  - rejected: unchanged lines, past end of file, missing file, a file only in the worktree, start after end;
  - rejected: paths `../x`, `/etc/passwd`, `~/x`, backslash, drive letter and empty;
  - rejected: an unchanged file and a git failure.

  Engine-level tests cover:
  - an accepted hunk turns a pass with no artifact into a pass;
  - three rejected hunks each fail with their reason;
  - a qualified pass is stored as pass;
  - fail, not met, not reported, flaky and reason wrong are each stored as fail;
  - not applicable is stored as pass without proof.
- **AC4, block:**
  - unit tests of the guidance check: empty repo, config instructions, blank config, skill, empty or missing `SKILL.md`, CLAUDE.md or AGENTS.md, empty file, folder named CLAUDE.md;
  - engine tests: the run blocks before the session and names what is missing (the session never starts), config instructions let it run, and an agent-reported `found: false` blocks the run.
- **AC5:** the tests above are in `packages/core`.
- **Not done:** I did not run the live verify-factory demonstration, as the task leaves that to the verify step.
- **Not enforced:** factory does not check that the walkthrough has one entry per step of each scenario in the approved plan. The plan is free-form markdown, and parsing it would be pattern matching. The prompt asks for it and the reviewer sees the walkthrough.
- **Not checked by tests:** that factory is blind to whether a hunk matches the requirement's wording. It checks only that the lines changed.
Left: - The web page that renders per-requirement status, method and proof as a Coverage table and the walkthrough frames is not built. That work is for later tasks in the TASK-82 series; this task covers the report schema, checking and `evidence.md`.
- A real run through the verify-factory skill is still to be done by the verify step.
- Factory does not yet rerun failing tests on the base commit to mark them old or new. The design marks that as planned (decision-3), and it is outside this task.
Evidence: verification-plan.md: the plan saved before any edit in the worktree.
narrow-tests.log: the narrow core run (verify-report, diff-hunks, drive-guidance, evidence, engine, prompt and review tests), 392 passed.
typecheck-core.log: `tsc` on packages/core, exit 0.
typecheck-all.log: `pnpm -r typecheck` for core, web and daemon, exit 0.
daemon-tests.log: the daemon package run after the CLAUDE.md fixture fix, 262 passed.
full-tests-first-run-daemon-failures.log: the first full `pnpm -r test` run, which failed 8 daemon tests because its test repo had no guidance; kept for the record.
full-tests.log: the final `pnpm -r test` run, all three packages passed, exit 0.
Plan file: saved before the first commit

Review of run 47 by opus: nothing blocks merging
All five acceptance criteria and the docs updates are met. I found no broken project rule and nothing that has to come out. Before or soon after merging, two things should be fixed: a "not applicable" status is stored as a pass with no proof, which gets around the rule that an unproven pass is a fail, and factory does not check that the walkthrough covers every scenario in the plan. Nobody looked at the walkthrough and decisions sections as rendered on the page.

Evidence for run 47: 11 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-82.3?run=47
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-09T17:10:29Z

---

executor: factory 902bef6-dirty
run: 45
starting: worktree

---

author: factory
created: 2026-12-09T17:42:00Z

---

executor: factory
run: 45
blocked: implement
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-09T19:03:00Z

---

executor: factory
run: 45
resumed by: web
from step: implement

---

author: factory
created: 2026-12-09T19:56:43Z

---

executor: factory
run: 45
blocked: implement
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-09T19:57:01Z

---

executor: factory
run: 45
resumed by: web
from step: implement

---

author: factory
created: 2026-12-09T20:12:27Z

---

executor: factory
run: 45
blocked: verify
reason: the test rerun `pnpm -r test` exited with code 1

---

author: factory
created: 2026-12-09T20:21:07Z

---

executor: factory
run: 45
resumed by: web
from step: implement

---

author: factory
created: 2026-12-09T20:26:31Z

---

executor: factory
run: 45
blocked: verify
reason: the test rerun `pnpm -r test` exited with code 1

---

author: factory
created: 2026-12-09T21:16:42Z

---

executor: factory
run: 45
resumed by: web
from step: implement

---

author: factory
created: 2026-12-09T21:20:15Z

---

executor: factory
run: 45
blocked: verify
reason: verify changed the worktree, which it may not (it may write only to the evidence folder). The changes may come from the agent, the test rerun or the dev server: packages/daemon/src/engine-host.test.ts

---

author: factory
created: 2026-12-09T21:25:02Z

---

executor: factory
run: 45
resumed by: web
from step: implement

---

author: factory
created: 2026-12-09T21:25:03Z

---

executor: factory
run: 45
blocked: verify
reason: verify was interrupted 3 times; not rerunning

---

author: factory
created: 2026-12-09T21:25:07Z

---

executor: factory
run: 45
resumed by: web
from step: implement

---

author: factory
created: 2026-12-09T21:25:07Z

---

executor: factory
run: 45
blocked: verify
reason: verify was interrupted 3 times; not rerunning

---

author: factory
created: 2026-12-09T21:25:15Z

---

executor: factory
run: 45
aborted by: web
retry: run 2 queued

---

author: factory
created: 2026-12-09T21:25:15Z

---

executor: factory 902bef6-dirty
run: 47
starting: worktree

---

author: factory
created: 2026-12-09T21:57:25Z

---

executor: factory
run: 47
merged: d390a09325d28418c0ada03bee7a84104b8fb4ea
branch: feature/TASK-82
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 47 (branch factory/TASK-82.3-r2) into feature/TASK-82 as commit d390a09325d28418c0ada03bee7a84104b8fb4ea.

Changed: The verify report now carries per-requirement status, method, proof excerpt, diff hunks and a note. It also carries a walkthrough, the agent's decisions and a `driveGuidance` flag.

- **Schema** (`engine/verify-report.ts`): `criteria` and `checks` entries take a status (pass, fail, not met, not reported, not applicable, flaky, reason wrong, qualified pass with a required `qualifier`). Each also takes a method (observed, test, read, none), a quoted `proof`, `artifacts`, optional `diffHunks` and a note. `walkthrough` holds scenarios with steps, and each step has exactly one of `frame` or `notObserved`. `decisions` hold a red, yellow or green severity, text and an optional requirement. The old shape with a `result` field now reads back as invalid.
- **Diff-hunk proof** (new `engine/diff-hunks.ts`): factory accepts a cited hunk when the path is plain and repo-relative, the file exists at HEAD, and the cited lines include a line changed in `git diff -U0 <base> HEAD`. A pass or qualified pass with neither a valid artifact nor a valid hunk becomes a fail, with the reason in the note.
- **Stored results** (`engine/evidence.ts`): they stay pass or fail, with no database migration. Pass, qualified pass and not applicable are stored as pass; every other status is stored as fail. Status, method and a proof excerpt (cut at 500 characters) are appended to the stored note.
- **Evidence page**: the evidence step checks each walkthrough frame like an artifact and turns a bad one into Not observed. `evidence.md` gets "Decisions the agent made" and "Walkthrough" sections.
- **Guidance block** (new `engine/drive-guidance.ts`, plus `engine.ts` and `constants.ts`):
  - Before the session, the run blocks with a message naming what is missing, unless the worktree has `verify.app.instructions`, a non-empty `.claude/skills/<name>/SKILL.md`, or a non-empty CLAUDE.md or AGENTS.md.
  - After the session, a report with `driveGuidance.found` false also blocks the run.
- **Prompts**: the verify prompt asks for the new fields and explains hunk proof. The review prompt's `formatVerifyResults` shows status, method and proof.
- **Test fixtures**: engine, resume, concurrency and daemon tests commit a CLAUDE.md, via the new `commitDriveGuidance` helper in `watcher/test-helpers.ts` and a CLAUDE.md in the daemon test project. Report fixtures use the new shape.
- **Docs**: DoD1, `systemArchitecture.md` and `repoStructure.md` updated. DoD2, `factory-design.md` section 8.3 updated: hunk proof and the guidance block are no longer "Planned", and it records the pass/fail mapping.

Committed as 0f62e5b on the task branch.

Two choices the reviewer may want to overrule:

- Factory does not decide which requirements are about docs, config or code structure. A hunk is accepted as proof for any entry that cites a valid one, and the prompt and reviewer carry that judgment.
- The deterministic guidance check cannot tell which skill is a verification skill, so any non-empty skill passes. The agent's `driveGuidance` report is the real judgment.

I also changed one thing from the saved plan, noted in `verificationPlan`: I added a guard so that status `fail` does not add a "status:" note. The other changes follow the plan.
Verified: - **Full test run:** `pnpm -r test` passes once at the end. The summary lines are:
  - web: 274 passed
  - core: Test Files 40 passed | 1 skipped (41); Tests 867 passed | 3 skipped (870)
  - daemon: 262 passed
  - exit 0
- **Earlier full run:** it failed 8 daemon tests, because the daemon test repo had no CLAUDE.md and the new guidance block fired. I fixed that fixture and kept the failing log.
- **Typecheck:** `pnpm -r typecheck` passes for core, web and daemon.
- **AC1, schema:** tests parse all 8 statuses and 4 methods and reject unknown ones. They reject a qualified pass with no qualifier or a blank one, and the old shape (`verify-report.test.ts`).
- **AC2, frames:** tests cover a step with a frame, with `notObserved`, with neither and with both. They also cover an empty walkthrough and an absolute frame path. Frame checking is tested for a missing file, an escaping path and a reserved name. An engine test checks the `evidence.md` walkthrough and decisions sections.
- **AC3, diff hunks:** tests run against a real temp git repo and cover:
  - accepted: covering added lines, partial overlap, an added file, a deletion spot;
  - rejected: unchanged lines, past end of file, missing file, a file only in the worktree, start after end;
  - rejected: paths `../x`, `/etc/passwd`, `~/x`, backslash, drive letter and empty;
  - rejected: an unchanged file and a git failure.

  Engine-level tests cover:
  - an accepted hunk turns a pass with no artifact into a pass;
  - three rejected hunks each fail with their reason;
  - a qualified pass is stored as pass;
  - fail, not met, not reported, flaky and reason wrong are each stored as fail;
  - not applicable is stored as pass without proof.
- **AC4, block:**
  - unit tests of the guidance check: empty repo, config instructions, blank config, skill, empty or missing `SKILL.md`, CLAUDE.md or AGENTS.md, empty file, folder named CLAUDE.md;
  - engine tests: the run blocks before the session and names what is missing (the session never starts), config instructions let it run, and an agent-reported `found: false` blocks the run.
- **AC5:** the tests above are in `packages/core`.
- **Not done:** I did not run the live verify-factory demonstration, as the task leaves that to the verify step.
- **Not enforced:** factory does not check that the walkthrough has one entry per step of each scenario in the approved plan. The plan is free-form markdown, and parsing it would be pattern matching. The prompt asks for it and the reviewer sees the walkthrough.
- **Not checked by tests:** that factory is blind to whether a hunk matches the requirement's wording. It checks only that the lines changed.
Left: - The web page that renders per-requirement status, method and proof as a Coverage table and the walkthrough frames is not built. That work is for later tasks in the TASK-82 series; this task covers the report schema, checking and `evidence.md`.
- A real run through the verify-factory skill is still to be done by the verify step.
- Factory does not yet rerun failing tests on the base commit to mark them old or new. The design marks that as planned (decision-3), and it is outside this task.

Review: nothing blocked merging. All five acceptance criteria and the docs updates are met. I found no broken project rule and nothing that has to come out. Before or soon after merging, two things should be fixed: a "not applicable" status is stored as a pass with no proof, which gets around the rule that an unproven pass is a fail, and factory does not check that the walkthrough covers every scenario in the plan. Nobody looked at the walkthrough and decisions sections as rendered on the page.
<!-- SECTION:FINAL_SUMMARY:END -->
