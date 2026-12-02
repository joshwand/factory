---
id: TASK-14
title: Evidence bundle
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-02T03:36:07Z'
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
- [x] #1 The run's evidence folder under FACTORY_HOME/runs/<run-id>/evidence/ holds the verify agent's markdown write-up, the artifacts it cites and the command results factory captured, in a package format this task defines for the verify agent to deliver
- [x] #2 A pass or fail per acceptance criterion and DoD item is stored on the run, each linked to the artifacts that show it
- [x] #3 The evidence summary is appended to task notes with links to the run's page in the factory web app, never absolute or home paths (tested)
- [x] #4 The evidence step owns the transition to the review status once verify and review exist
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## How to review

- Branch `task-14` (9 commits on top of main 6aba9c3). Nothing is merged to main; only this review record and its screenshots are on main.
- Diff: `git diff main...task-14`
- Run it: the build used below lives in the worktree `.claude/worktrees/agent-a66902d11158ae795` (same commits as `task-14`). A separate factoryd from that build is still running on port 4848 with `FACTORY_HOME=/tmp/task14-home` and the scratch project `/tmp/task33-scratch`. Open it with `FACTORY_HOME=/tmp/task14-home node packages/daemon/dist/cli.js open` from that worktree, then look at scratch tasks TASK-11 and TASK-12. Your own factoryd on main was not touched.

## What changed for you

After implement, every run now goes through an evidence step before it waits for you. The step:

- saves `git log`, `git diff --stat`, `git status --porcelain` and the setup logs under `factory/` in the run's evidence folder;
- reads the verify agent's report, checks each file it cites, and stores a pass or fail for every acceptance criterion and Definition of Done (DoD) item on the run;
- writes `evidence.md`, which the task page already shows;
- adds a short summary to the task notes with a link to the run page;
- moves the task to Pending Review.

Verify (TASK-15) does not exist yet, so on a real run today every item shows "no result reported". Scratch run 15, before any verify report existed:

![Task page for a run with no verify report](../../_memory/knowledgeBase/evidence/TASK-14/run15-no-verify.png)

To show the other path, I planted a verify report by hand on scratch run 15 and let the evidence step rerun. The report had a valid pass (AC 1), a pass citing a missing file (AC 2), a pass for an AC the task does not have (AC 3), and a check citing one of factory's own files. AC 2 and AC 3 became fails with the reason in the note, and the reserved file was dropped from the check:

![Task page after a planted verify report](../../_memory/knowledgeBase/evidence/TASK-14/run15-planted-report.png)

That screenshot shows the check row's name twice ("check \"edge cases\": edge cases"). Commit 4e97732, made after the screenshot, fixes that. Scratch run 16 has one AC and one DoD item, numbered the way the task numbers them:

![Run with an AC and a DoD item](../../_memory/knowledgeBase/evidence/TASK-14/run16-ac-and-dod.png)

The links in evidence.md open the in-app file viewer:

![factory/git-log.txt opened from evidence.md](../../_memory/knowledgeBase/evidence/TASK-14/git-log-viewer.png)

Notes summary written by the step (scratch TASK-12):

```
Evidence for run 16: 0 pass, 2 fail
Verify has not run: no results were reported.
Failing: AC 1, DoD 1
Run page: http://127.0.0.1:4848/p/task33-scratch/t/TASK-12?run=16
```

The package format TASK-15 has to deliver: the verify session returns a structured report with a write-up, one result per acceptance criterion and DoD item (kind, number, pass or fail, artifact paths relative to the evidence folder, note), and named checks for regressions and working agreements. Factory keeps `evidence.md` and `factory/` for itself; the agent may not cite them.

## Changes nobody asked for

- New shared numbering of acceptance criteria and DoD items (`task-items.ts`), now also used by the implement prompt. It uses Backlog's own item index and skips empty items. Before this, the prompt numbered by position, so a task with an empty item would have shown the agent different numbers.
- Migration 4 adds a nullable `output` column to steps and an `evidence_results` table.
- `RunEngine` takes a new required `webPort` option, used to build the run link.
- GET /api/runs/:id carries a new `evidenceResults` field.
- systemArchitecture.md, repoStructure.md and design section 8.3 are updated.

## Evidence per criterion

| Item | Result | How it was shown | Artifact |
| --- | --- | --- | --- |
| AC 1: evidence folder holds the verify agent's write-up, the artifacts it cites and the command results factory captured, in a format this task defines | shown | Engine test plus live runs 15 and 16 | test "writes evidence.md with the write-up, artifact links and captured files, and leaves cited artifacts untouched"; verify-report.test.ts schema cases; [run 15 evidence.md](../../_memory/knowledgeBase/evidence/TASK-14/run15-evidence.md); screenshots above |
| AC 2: a pass or fail per AC and DoD item stored on the run, linked to its artifacts | shown | Engine, store and API tests; live planted report | tests "stores a result per criterion, DoD item and check...", "turns a pass that cites a missing file into a fail...", "refuses artifacts that escape the evidence folder...", "refuses factory's own files as artifacts...", "counts a report entry for an item the task does not have as a fail"; evidence-results.test.ts; planted-report screenshot |
| AC 3: summary in task notes with a link to the run page, never absolute or home paths (tested) | shown | Unit and engine tests; live notes | tests "appends a summary with counts, failing items and the run page link, and no absolute or home paths", "lists failing checks by position and never by their agent-chosen name"; notes excerpt above |
| AC 4: the evidence step owns the transition to the review status | shown | Engine tests; live runs | tests "owns the hand-off to review...", "blocks the run and leaves the task active when the evidence folder is a symlink", "a rerun after an interruption" (four interruption points, one notes summary each); run 16 steps table |
| DoD 1: review systemArchitecture.md and repoStructure.md | shown | Both updated on the branch | diff |
| DoD 2: reconcile the design | shown | Section 8.3 rewritten on main (6aba9c3) after your corrections; package-format paragraph added on the branch | diff |
| DoD 3: narrow tests, then the full pnpm -r test once | shown | core 308 passed + 2 skipped, daemon 117, web 152; typecheck clean | [test summary](../../_memory/knowledgeBase/evidence/TASK-14/test-summary.txt) |

## Deviations, judgment calls and open questions

1. TASK-14 criterion 4 still says "once verify and review exist". The evidence step owns the transition now, because nothing sits between implement and Pending Review.
2. When verify (TASK-15) blocks a run, for example a failing test rerun, the run never reaches the evidence step. So the runs that most need evidence get no evidence.md and no results. Should the evidence step also run when verify blocks? That is a TASK-15 decision.
3. A second evidence round after a send-back is skipped, because the step treats any finished evidence step as final. TASK-31 (approve, send back, abort) has to handle this.
4. Notes are written once per run, guarded by an event. A crash in the instant between the notes write and the event can still duplicate the summary. Scratch TASK-11 shows two summaries for a different reason: the first came from the build before that guard existed.
5. After a factoryd restart its token changes, so a run link clicked from the notes may need `factory open` again first. This predates this task.
6. The path checks for evidence files exist in two places, core and the daemon. They follow the same rules; merging them was left out to avoid changing daemon code this task does not need.
7. Old scratch rows: a verify report entry for an item the task does not have keeps the agent's claimed result only in the note, and its artifacts are not listed.

## Independent review

Built by Sonnet subagents; reviewed by an Opus subagent on the diff. It found nothing blocking. Findings and what was done:

1. Notes appended twice when the step reruns: fixed with a once-per-run event; tests interrupt at four points.
2. Agent-chosen check names went into the notes and could carry a path: notes now list checks by position.
3. Entries for items the task does not have counted as passes: now stored as fails.
4. Numbering differed between the prompt and the evidence step: shared helper using Backlog's index.
5. A report from a failed or interrupted verify step could be used: only finished verify steps count.
6. Factory's own files could be cited, and were deleted on rerun: names reserved, citations refused, schema tells the agent.
7. An invalid report was reported as "verify has not run": now says the report was invalid.
8. Verify blocking skips evidence: left as open question 2.
9. Design not updated: section 8.3 paragraph added.
10. Nits (regex constants, path agreement between schema and checker, markdown escaping, duplicate entries, symlinked setup logs, folder check order, uncommitted changes not captured): all fixed.

## Diff summary

- Store: `migrations.ts` (migration 4), `store.ts` (step output, evidence results), tests.
- Engine: `evidence.ts` (capture, artifact checks, evidence.md, notes summary), `verify-report.ts` (the report format), `artifact-path.ts` (shared path rules), `task-items.ts` (numbering), `engine.ts` (evidence step and hand-off to review), `constants.ts`, `prompt.ts` (uses the shared numbering), tests.
- Daemon: `engine-host.ts` and `factoryd.ts` pass the web port; `api-routes.ts` adds `evidenceResults`; test.
- Web: one test assertion for the new run state.
- Docs: systemArchitecture.md, repoStructure.md, design section 8.3.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Runs now go implement, evidence, awaiting-human. The evidence step captures git log, diffstat, git status and setup logs under factory/ in the run's evidence folder, validates the verify report's cited artifacts, stores a pass or fail per acceptance criterion, DoD item and check on the run (evidence_results, migration 4), writes evidence.md, appends a notes summary with the run-page link (once per run), and moves the task to Pending Review. Defines the verify report format TASK-15 must deliver. Approved by the user and merged as d558e8d; tests on main: core 308 + 2 skipped, daemon 117, web 152. Open: whether evidence runs when verify blocks a run (decide in TASK-15); a second evidence round after send-back (TASK-31).
<!-- SECTION:FINAL_SUMMARY:END -->
