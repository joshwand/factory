---
id: TASK-82.3
title: >-
  Verify reports per-requirement method and proof excerpts, walkthrough frames
  and agent decisions
status: In Progress
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-09T20:26:31Z'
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
- [ ] #1 The verify report schema carries per requirement a status (pass, fail, not met, not reported, not applicable, flaky, reason wrong, or a qualified pass), a method, a proof excerpt and a note
- [ ] #2 The report carries one frame per step of each approved scenario, or Not observed with what the frame needed to show
- [ ] #3 A cited diff hunk (file and line range at the run's commit) is accepted as proof after factory checks it exists; an uncited pass that the diff does not support is still a fail
- [ ] #4 Verify blocks the run, saying what is missing, when the repo gives no documented way to drive the real app (a verification skill, or instructions in CLAUDE.md or AGENTS.md)
- [ ] #5 Tests in packages/core cover the schema, diff-hunk checking and the block
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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
<!-- COMMENTS:END -->
