---
id: TASK-14
title: Evidence bundle
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-01T23:39:05Z'
labels:
  - m2
  - evidence
dependencies:
  - TASK-34
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - _memory/knowledgeBase/reference/existing-workflow.md
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The human reviews a run from its evidence, and the task record needs a summary of it. This task is factory's side of the evidence contract: the package format the verify agent (TASK-15) must deliver, checking that package, storing it on the run, summarising it in the task, and handing the task to review. Kept light: the verify agent's own write-up and artifacts plus the command results factory captured, with one structured piece, a result per acceptance criterion and DoD item (design section 8.3).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The run's evidence folder under FACTORY_HOME/runs/<run-id>/evidence/ holds the verify agent's markdown write-up, the artifacts it cites and the command results factory captured, in a package format this task defines for the verify agent to deliver
- [ ] #2 A pass or fail per acceptance criterion and DoD item is stored on the run, each linked to the artifacts that show it
- [ ] #3 The evidence summary is appended to task notes with links to the run's page in the factory web app, never absolute or home paths (tested)
- [ ] #4 The evidence step owns the transition to the review status once verify and review exist
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Approach (user decisions 2026-12-01: TASK-14 before TASK-15; full http link in notes)

TASK-14 is factory's side of the evidence contract. The verify agent (TASK-15) produces the evidence; this task defines what it must deliver and what factory does with it. Until TASK-15 exists, runs go implement -> evidence -> awaiting-human and the evidence step finds no verify report, so every criterion is stored as "no result reported" and the notes say verify has not run.

Package format (defined in core, used by TASK-15):
- Artifact files the agent saves anywhere under the run's evidence folder.
- A structured report returned as the verify session's structured output (zod schema `verifyReportSchema`): `writeUp` (markdown), `criteria` (one entry per acceptance criterion and DoD item: kind ac|dod, number, result pass|fail, artifacts as paths relative to the evidence folder, note) and `checks` (regression and working-agreement checks: name, result, artifacts, note).
- The verify step stores its report on its step row (new nullable `output` column on steps, migration 4). TASK-14 reads it; TASK-15 writes it.

Evidence step (plain code, no agent session), recorded as a step row with role and run state `evidence`, resumable after a restart:
1. Capture command results into evidence/factory/: `git log --oneline base..HEAD`, `git diff --stat base..HEAD`, and copies of the prepare step's setup logs.
2. Read the latest verify report for the run. Validate each cited artifact: relative path, inside the evidence folder after resolving symlinks, file exists. A pass with no valid artifact becomes fail with the reason recorded. Each acceptance criterion and DoD item of the task that the report leaves out is stored as fail, "no result reported".
3. Store results on the run: new table `evidence_results` (run id, kind ac|dod|check, number or name, text as of evidence time, result, artifacts JSON, note) in migration 4, replaced wholesale on a rerun of the step. Exposed on GET /api/runs/:id for TASK-29.
4. Write evidence/evidence.md: factory facts from the store (task, branch, commits, base, cost and duration per step), the verify agent's write-up, a results table per criterion and check with relative links to artifacts, then the captured command results.
5. Append the summary to task notes: pass and fail counts, failing items by kind and number, link `http://127.0.0.1:<webPort>/p/<slug>/t/<task>?run=<id>`. No absolute or home paths.
6. Set the task to the review status and the run to awaiting-human (handOffToReview moves into this step). An evidence step error blocks the run and leaves the task in its active status.

Build with subagents in a worktree on branch task-14, in slices: (a) schema, migration, store methods; (b) evidence step in the engine with the fake runner tests; (c) API field; (d) live dogfood run and browser check.

## Verification plan

AC1 (evidence folder holds write-up, cited artifacts, captured command results; format defined): engine test with the fake runner where a stored verify report cites a file the test wrote; assert evidence.md contains the write-up and links, the cited file is untouched, and evidence/factory/ holds git-log, diffstat and prepare logs. Schema unit tests: a valid report parses; bad kind, result or non-relative path is rejected. Live: one dogfood run on a small scratch task; paste `ls -R` of the evidence folder and evidence.md (results all "no result reported", since verify does not exist yet).
AC2 (pass/fail per criterion stored, linked to artifacts): store round-trip test for evidence_results; engine tests for all pass with valid artifacts; pass citing a missing file becomes fail; criterion omitted becomes fail; artifact path escaping the folder (../, absolute, symlink out) is refused; task with no criteria and no DoD; rerun replaces rows instead of duplicating. API test that GET /api/runs/:id carries the results.
AC3 (summary in notes with web link, no absolute/home paths): formatter unit test asserting the link format and that the text contains neither the factory home, the worktree path, `~/` nor `/Users/`; engine test reading the fake backlog's appended notes; live run's notes pasted.
AC4 (evidence step owns the transition to review): engine tests that after implement the run passes through state `evidence` before awaiting-human and the status change comes from the evidence step; evidence failure blocks the run with the task left active; restart test that an interrupted evidence step reruns and produces the same rows.
DoD1/DoD2: compare systemArchitecture.md, repoStructure.md and design sections 6 and 8.3 with the change; record edits or why none.
DoD3: core, daemon and web suites individually, then `pnpm -r test` once; summary line in notes.

Edge cases: implement summary missing still reaches evidence; asked implement step never triggers evidence; criterion text changed between implement and evidence (match by kind and number, store text at evidence time); notes write failure is logged, not fatal; evidence folder replaced by a symlink is refused (same rule as the daemon's evidence root check).
Nearby features to re-check: TASK-19 task page renders the new evidence.md and file list (browser check on the live run); operator question flow; plan merge into Implementation Plan; blocked-run comment; existing runs without an evidence step still load in the web app.
<!-- SECTION:PLAN:END -->
