---
id: TASK-98.1
title: README should explain factory and get a new user to a first run
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:11Z'
updated_date: '2026-12-15T20:43:09Z'
labels: []
dependencies: []
parent_task_id: TASK-98
ordinal: 104000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
There is no README. A visitor to the repo needs to learn what factory is and get one task through it without reading _memory/. Other docs pages (later subtasks) link from here; leave a docs index section that those subtasks fill in.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 README.md states in its opening paragraph what factory does: watches Backlog.md projects and drives Claude Code sessions through plan, implement, review, verify and evidence in a worktree, then waits for human approval
- [x] #2 README lists prerequisites with versions where they matter: Node, pnpm, the backlog CLI, a logged-in Claude Code, git; it does not assume asdf or any path on the author's machine
- [x] #3 README gives install and build steps and a quick start that goes from factory start to a task assigned to @factory in the ready status, to plan approval, to approving the result
- [x] #4 Every command in the quick start was run on a scratch FACTORY_HOME and project during verification, with the output saved as evidence
- [x] #5 README has a Documentation section linking to the docs/ pages that exist at merge time
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 89 verification plan

### Implementation plan

Files: create `README.md`; update `_memory/basicTruths/repoStructure.md` (list README.md and its docs index section). No code changes.

Gather facts by running things first, on a scratch `FACTORY_HOME` (mktemp dir), never `~/.factory` or port 4747:

1. Run the real flow once to learn exact commands and output. Make a scratch project: `git init -b main`, an initial commit, `backlog init --defaults`, set statuses so the project has a ready status (for example To Do, Up Next, In Progress, Pending Review, Done), write `factory.yml`, run `factory projects add <path>`. Set `webPort` in the scratch `config.yml` to a free port.
2. Decide how a new user gets a `factory` command after `pnpm install && pnpm build`. The bin is `packages/daemon/dist/cli.js`. Try `pnpm link --global` from `packages/daemon` on a shell without asdf. If it does not work, document `node packages/daemon/dist/cli.js` (or a shell alias) instead, and say that.
3. Versions. Developed on Node 25.2.1 (`.tool-versions`); the store uses built-in `node:sqlite`. State a minimum Node only if you checked it, otherwise write "developed and tested on Node 25.2.1". pnpm 10.17.1 is pinned in `packageManager` (use corepack). Backlog.md CLI tested at 1.57.4 (`npm i -g backlog.md`; confirm the package name with `npm view`). Claude Code installed and logged in (the runner drops `ANTHROPIC_API_KEY`, so it uses the CLI login). git with worktree support. No asdf, no author paths.
4. `factory.yml` minimum (from `packages/core/src/config/schema.ts`): `statusMap` with ready, active, review, done, each an existing Backlog status. Trigger defaults: assignee `@factory`, status role `ready`. Models default to sonnet (implement) and opus (review); they must differ. `perRunUsd` defaults to $10: mention it, and show a lower cap in the quick start.

README.md structure:

- Title and opening paragraph (criterion 1): factory watches Backlog.md projects and drives Claude Code sessions through plan, implement, review, verify and evidence in a git worktree, then waits for human approval before merging. Short "how a run goes" list: assign to @factory in the ready status, factory plans and parks at awaiting-plan, you approve the plan, it implements, verifies, reviews and writes evidence, then parks at awaiting-human ("Ready for review"), you approve and it merges. Say plainly that approval is by web app, `factory approve <run-id>`, or (for the plan only) moving the task to the active status.
- Prerequisites with versions (criterion 2).
- Install and build: clone, `pnpm install`, `pnpm build`, command setup from step 2.
- Quick start (criterion 3): export a scratch or real `FACTORY_HOME`; prepare a project (`factory.yml` example, statuses); `factory projects add`; `factory start --detach`; `factory open` (web app); create a task with `backlog task create ... -s "<ready status>" -a @factory`; watch it reach "Plan to approve" on the board; approve the plan (`factory approve <run-id>` or the web Approve plan button, with the run id from the board or the Runs view); wait for "Ready for review"; read the evidence on the task page; `factory approve <run-id>` to merge; `factory stop`. Note that a first run spends real Claude money and name the cap.
- Short "Where things live" (FACTORY_HOME contents: config.yml, state.db, logs, worktrees, runs/<id>/evidence) only if verified during the run.
- Documentation section (criterion 5): the folder `docs/` does not exist now, so the section is a short index. At merge time, list only docs pages that exist (`ls docs`); if none, keep a table or list with a one-line note that later subtasks add pages under `docs/`, and make no link to a missing file. Check every relative link resolves.
- Development: `pnpm build`, `pnpm test`, `pnpm typecheck`; point to the `.claude/skills/verify-factory` skill for contributors.

Every command in the quick start must be copy-pasteable as written, with placeholders marked clearly.

Memory docs (definition of done 1 and 2): add README.md and the docs index to `repoStructure.md`. `systemArchitecture.md` needs no update because behavior does not change; record that. For `factory-design.md`, grep it for a README, docs or install open question; update it if one exists, otherwise note that no deviation arose. Do not edit task files or run backlog write commands in the project's own backlog.

### Verification plan

Verification will run the README's quick start for real on a scratch instance and save the transcript.

### Scenarios

1. First-time reader (cold read): a visitor opens README.md and learns what factory is.
   1. Read the opening paragraph.
   2. Check it names watching Backlog.md projects, the steps plan, implement, review, verify, evidence, the worktree and the wait for human approval.
2. Install and build on a clean checkout: a user follows the prerequisites and install steps.
   1. Clone or use a fresh worktree copy, run `pnpm install` and `pnpm build` as written.
   2. Set up the `factory` command exactly as the README says and run `factory help`.
3. Quick start happy path: a user goes from nothing to one merged task.
   1. Set a scratch `FACTORY_HOME` and scratch project as the README says.
   2. `factory projects add`, `factory start --detach`, `factory open --print`.
   3. Create a task assigned to @factory in the ready status with the README's `backlog task create` line.
   4. Wait for the run to reach "Plan to approve"; approve the plan with the README's command.
   5. Wait for "Ready for review"; approve the result; confirm the merge and task Done.
   6. `factory stop`.
4. Error and empty cases: a project that is missing a status or `factory.yml` (confirm `factory projects list` or the daemon reports the error the README tells the user to expect, if the README says so); the web port already in use (README mentions `webPort`); a second `factory start` is refused. Only claims the README makes are tested.
5. Documentation links: a user clicks each link in the Documentation section and in the README body; none should be dead.

### Evidence and cost

Use the repo skill `.claude/skills/verify-factory` for the scratch daemon, port choice (4800 to 4999, never 4747), Doctor, `drive.py snap` for web screenshots (headless Playwright, cropped to the board and task page) and Cleanup. The README's own commands, not the skill's seed scripts, will drive the quick start so the README text is what gets tested. Save the full terminal transcript with each command and its output, a board screenshot at "Plan to approve" and at "Ready for review", the final task file status, and `git log` showing the merge. One agent run on Haiku with a $0.50 cap costs about $0.2 to $0.5, below the $2 allowance. Cleanup afterwards and confirm the user's factoryd on 4747 is unchanged.

### Expected methods

Acceptance criteria:
1. Opening paragraph states what factory does: read (README against the criterion).
2. Prerequisites with versions, no asdf or author paths: read, plus a grep for `asdf`, `/Users/` and `josh` returning nothing; versions checked against `package.json`, `.tool-versions` and `backlog --version` output.
3. Install, build and quick start from `factory start` to @factory task in the ready status, plan approval and result approval: observed (the full flow on the scratch instance).
4. Every quick start command run on a scratch FACTORY_HOME and project, output saved: observed, with the transcript saved as evidence and each README command matched to a transcript line.
5. Documentation section links only to existing docs/ pages: test (a script that extracts relative links from README.md and checks each target exists), plus read.

Definition of done:
1. basicTruths review: read (diff of repoStructure.md, and a stated reason for systemArchitecture.md).
2. Design doc reconciliation: read (design doc grep, update or recorded reason in the task notes).
3. Tests: test (a narrow run, then a final full `pnpm -r test` with the summary line pasted). A README-only change does not touch code, so the narrow run is a typecheck plus the link check.

### Nearby features to re-check

`factory projects add/list`, `factory open --print`, `factory approve` on both an awaiting-plan and an awaiting-human run, and `factory stop`, since the quick start leans on them.

<!-- factory:end run 89 plan -->

## Run 94 verification plan

### Implementation plan

Files: create `README.md`; update `_memory/basicTruths/repoStructure.md` (add README.md and its docs index section). No code changes. Follow the earlier plan, with these specifics.

1. Learn the real commands first. Run the flow once on a scratch `FACTORY_HOME` (`mktemp -d`), never `~/.factory` or port 4747. Build the scratch project by hand with the steps the README will list (git init -b main, an initial commit, `backlog init`, statuses To Do / Up Next / In Progress / Pending Review / Done, `factory.yml`). The verify-factory skill's `seed-project.sh` is a reference only, so the README text itself is what gets tested. Pick a free `webPort` (4800 to 4999).
2. Decide how a user gets a `factory` command. Try `pnpm link --global` from `packages/daemon` in a shell with no asdf. If it fails, document `node packages/daemon/dist/cli.js` or a shell alias and say so.
3. Versions. Node: developed and tested on 25.2.1 (`.tool-versions`; the store uses built-in `node:sqlite`); claim a minimum only if checked. pnpm: pinned in `packageManager` (use corepack). Backlog.md CLI: confirm the npm package name with `npm view` and the tested version with `backlog --version`. Claude Code installed and logged in (the runner drops `ANTHROPIC_API_KEY`). git with worktree support. No asdf, no `/Users/...` paths, no author name.
4. `factory.yml` minimum from `packages/core/src/config/schema.ts`: `statusMap` with ready, active, review, done; trigger defaults (assignee `@factory`, ready role); implement and review models must differ; `perRunUsd` defaults to $10, so show a lower cap in the quick start and warn the run spends real money.
5. README.md sections, in order:
   - Title and opening paragraph (criterion 1): watches Backlog.md projects and drives Claude Code sessions through plan, implement, review, verify and evidence in a git worktree, then waits for human approval before merging. Add a short "how a run goes" list: awaiting-plan ("Plan to approve"), plan approval, then awaiting-human ("Ready for review"), result approval and merge. Say approval is by web app, `factory approve <run-id>`, or for the plan only by moving the task to the active status (check this claim in the code or run it before keeping it).
   - Prerequisites (criterion 2).
   - Install and build: clone, `pnpm install`, `pnpm build`, command setup from step 2.
   - Quick start (criterion 3): export `FACTORY_HOME`; prepare a project with `factory.yml`; `factory projects add`; `factory start --detach`; `factory open`; `backlog task create ... -s "<ready status>" -a @factory`; wait for "Plan to approve"; approve the plan; wait for "Ready for review"; read the evidence; `factory approve <run-id>`; `factory stop`. Every command copy-pasteable with placeholders marked.
   - "Where things live" in FACTORY_HOME, only what the run confirmed.
   - Documentation (criterion 5): `docs/` does not exist now. At merge time list only pages that exist (`ls docs`). If none, keep an index list with a one-line note that later subtasks add pages under `docs/`, and link nothing missing. Check each relative link resolves.
   - Development: `pnpm build`, `pnpm test`, `pnpm typecheck`; point to `.claude/skills/verify-factory`.
6. Memory docs. Add README.md and the docs index to `repoStructure.md`. `systemArchitecture.md` needs no update (no behavior change); record that. `factory-design.md`: a grep for README, docs and install found only unrelated hits (lines 131, 275, 581, 926), so record that no README or docs open question exists and no deviation arose, unless the run turns up a real deviation.
7. Do not edit task files or run backlog write commands in the project's own backlog.

### Verification plan

Verification will run the README's quick start for real on a scratch instance and save the transcript.

### Scenarios

1. First-time reader (cold read): a visitor opens README.md and learns what factory is.
   1. Read the opening paragraph.
   2. Check it names watching Backlog.md projects, the steps plan, implement, review, verify, evidence, the worktree and the wait for human approval.
2. Install and build on a clean checkout: a user follows prerequisites and install steps.
   1. Use a fresh worktree copy; run `pnpm install` and `pnpm build` as written.
   2. Set up the `factory` command exactly as the README says and run `factory help`.
3. Quick start happy path: a user goes from nothing to one merged task.
   1. Set a scratch `FACTORY_HOME` and scratch project as the README says (cap at or below $0.50, Haiku models).
   2. `factory projects add`, `factory start --detach`, `factory open --print`.
   3. Create a task assigned to @factory in the ready status with the README's `backlog task create` line.
   4. Wait for "Plan to approve"; approve the plan with the README's command.
   5. Wait for "Ready for review"; approve the result; confirm the merge and task Done.
   6. `factory stop`.
4. Error and empty cases: only for claims the README makes. A second `factory start` is refused; `webPort` already in use behaves as the README says; a project missing a status or `factory.yml` gives the error the README describes.
5. Documentation links: extract every relative link from README.md and check each target exists; none is dead.

### Evidence and cost

Use `.claude/skills/verify-factory` for Doctor-style checks (port 4800 to 4999, never 4747), `drive.py snap` for headless Playwright screenshots (board at "Plan to approve" and at "Ready for review", cropped with `--focus`, plus the task page) and `cleanup.sh`. The README's own commands drive the quick start, not the skill's seed scripts. Save the full terminal transcript (each command and output), screenshots, the final task file status, `git log` showing the merge, and the link-check output. Expected cost: one Haiku agent run with a $0.50 cap, about $0.2 to $0.5, within the $2 allowance. Afterwards confirm the user's factoryd on 4747 is unchanged (same pid via `lsof`; never print `~/.factory/factoryd.json`) and the scratch port is free.

### Nearby features to re-check

`factory projects add/list`, `factory open --print`, `factory approve` on an awaiting-plan run and on an awaiting-human run, and `factory stop`.

### Expected methods

Acceptance criteria:
1. Opening paragraph states what factory does: read.
2. Prerequisites with versions, no asdf or author paths: read, plus a grep of README.md for `asdf`, `/Users/` and `josh` returning nothing; versions checked against `package.json`, `.tool-versions` and `backlog --version`.
3. Install, build and quick start through plan approval and result approval: observed (full flow on the scratch instance).
4. Every quick start command run on a scratch FACTORY_HOME and project, output saved: observed, with each README command matched to a transcript line.
5. Documentation section links only to existing docs/ pages: test (link-extraction script), plus read.

Definition of done:
1. basicTruths review: read (diff of repoStructure.md and the stated reason for systemArchitecture.md).
2. Design doc reconciliation: read (grep result and the note in task notes).
3. Tests: test. A narrow run first (`pnpm typecheck` plus the link check, since no code changes), then one full `pnpm -r test` with the summary line pasted in the task notes.

<!-- factory:end run 94 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session b9f0e08c-8625-45b9-b312-a493eb0c83f8:
Changed: Added README.md (what factory is, how a run goes, prerequisites with versions, install and build, a 7-step quick start, where things live, a Documentation section, development notes). Added a README.md entry to _memory/basicTruths/repoStructure.md. No code changes. Committed on the task branch.
Verified: The quick start's setup half ran for real on a scratch FACTORY_HOME and project (port 4871, never 4747). That covered the project setup, `projects add` and `projects list`, `start --detach`, `open --print`, a second `start` (refused, exit 1), the web app answering 200, and `stop`. The `factory` command via a symlink to dist/cli.js was checked, and it keeps its executable bit after a rebuild. `pnpm link --global` failed, so the README says so. A link check found the 2 relative links resolve. A grep for `asdf`, `/Users/` and `josh` in README.md found nothing. Typecheck passed. Full `pnpm -r test` passed: web 402, core 1109 (3 skipped), daemon 297. NOT run: creating the @factory task, plan approval, result approval, merge and the board screenshots. Those spend real Claude money, and the plan assigns them to the verify step. The README's statements about the card text, the Approve plan button and approve-by-moving-to-active come from the plan and the design, and are untested in the app. Definition of done 1: repoStructure.md updated. systemArchitecture.md needs no change because behavior is unchanged. Definition of done 2: factory-design.md has no README or docs open question (grep found none), so there is no deviation to record. I cleaned up the scratch project and daemon. No background processes remain.
Left: The verify step should run quick start steps 4 to 7 on a scratch instance and save the board screenshots at "Plan to approve" and "Ready for review", the final task status and the `git log`. The Documentation section has no docs/ pages to link yet, because docs/ does not exist. It links the design doc and says later changes add pages under docs/. I did not run `webPort` in-use or missing-`factory.yml` error cases. The README makes no claim about their error text, but it warns that an invalid config.yml makes factoryd fall back to port 4747. I saw that fallback happen in the logs.
Evidence: /Users/josh/.factory/runs/89/evidence/quickstart-setup-transcript.txt: the README's quick-start steps 1 to 3 run with their output, including the refused second start, web 200 and stop
/Users/josh/.factory/runs/89/evidence/readme-links-and-forbidden-words.log: relative-link check (all resolve) and the grep for asdf, /Users/ and josh (no matches)
/Users/josh/.factory/runs/89/evidence/typecheck.log: `pnpm typecheck`, exit 0
/Users/josh/.factory/runs/89/evidence/full-test.log: full `pnpm -r test`, exit 0, with per-package pass counts

Review of run 89 by opus: blocks merging
The README's quick start does not reach a merge as written. Factory's verify step blocks the run because the scratch project has no CLAUDE.md, AGENTS.md or verify skill, so AC3 (quick start through result approval) and AC4 (every quick start command run and saved) are not met. The README's card labels also don't match the board ("Plan ready for you" and "Ready for your review"), and the DoD2 design-document check is not recorded. Everything else is in order, including prerequisites, install, links and tests.

Fix round 2 (review), session b9f0e08c-8625-45b9-b312-a493eb0c83f8:
Changed: README.md only, committed. (1) Quick start step 2 now creates a CLAUDE.md with verification instructions in the scratch project, and explains that verify blocks without one ("the repo gives verify no documented way to drive the real app") and what to add in your own projects (CLAUDE.md or AGENTS.md, a skill under .claude/skills, or verify.app.instructions). (2) Labels now match the board: "Plan ready for you" and "Ready for your review" on the card, with "Plan to approve" named as the task page heading. (3) Added one passage on "Question for you", "Blocked" and "Review blocks, your call", with `factory reply` and `factory resume <task-id>`.
Verified: Reran the whole quick start from the README's own code blocks on a scratch FACTORY_HOME (port 4871), with no workaround. The run reached "Plan ready for you" after about 16 s. `factory approve 1` approved the plan. The run went through implement, verify and review to "Ready for your review" at about 65 s ($0.36) with no block at verify. `factory approve 1` merged it (merge and close commits, greeting.txt = hello, task Done), then `factory stop`. Link check passed, no asdf, /Users/ or josh in the README, typecheck passed, and full `pnpm -r test` passed. DoD2: factory-design.md already records the verify guidance rule (around line 821, TASK-82.3), so no design change is needed. DoD1: systemArchitecture.md needs no change because behavior is unchanged. A mistake during my first rerun attempt: the shell did not carry FACTORY_HOME between blocks, so the commands briefly ran against the user's real factoryd on 4747. That added the demo project to the user's config.yml, and a task file landed in this worktree's backlog. I removed the project with `factory projects remove` (the project list is back to the original three) and deleted the stray task file. No run was started in the user's instance because the demo project had no task. I then reran correctly with one shell session and a FACTORY_HOME guard. The early-exit port in-use case and the fallback to 4747 on an invalid config.yml are still untested; the README only warns about the fallback.
Left: 
Evidence: /Users/josh/.factory/runs/89/evidence/round-2/quickstart-full-transcript.txt: README blocks 0 to 3 as run (setup, project, add, start, open, task create) plus the poll summary to "Plan ready for you", plan approval and "Ready for your review"
/Users/josh/.factory/runs/89/evidence/round-2/quickstart-approve-merge-stop.txt: `factory approve 1` merge output, git log with the merge, greeting.txt, task status Done, `factory stop`
/Users/josh/.factory/runs/89/evidence/round-2/readme-links-and-forbidden-words.log: link check and forbidden-word grep
/Users/josh/.factory/runs/89/evidence/round-2/typecheck-and-full-test.log: `pnpm typecheck` and full `pnpm -r test`, exit 0

Session 3b171c27-8e10-4418-be15-12db18d69525:
Changed: Added README.md: opening paragraph and a five-step run outline, prerequisites table, install and build (including `pnpm link --global ./packages/daemon` for the `factory` command), a quick start, where state lives, a command table, an empty Documentation index between `docs-index` comment markers, and development commands. Added a README entry to _memory/basicTruths/repoStructure.md. Committed as 124862b. No code changes.

Running the quick start turned up four problems, and the README now covers each:
- `backlog config set statuses` is refused by the CLI, so the README edits `backlog/config.yml` with sed.
- The `haiku` model alias failed the plan step's structured output, so the README uses `claude-haiku-4-5` for implement and `sonnet` for review.
- Verify blocks the run when the project has no CLAUDE.md, AGENTS.md, skill or `verify.app.instructions`, so the demo project gets a CLAUDE.md.
- `backlog task list` has to run from inside the project, so that block now starts with `cd "$DEMO"`.
Verified: - **Quick start, criteria 3 and 4:** I ran each quick-start bash block extracted from README.md on a scratch FACTORY_HOME, project and port 4850. The substitutions were scratch paths, `factory open` changed to `factory open --print`, and `webPort: 4850` pre-written into config.yml as the README's port note describes. Final pass: Plan to approve, `factory approve 1`, Ready for review, `factory approve 1` merged, task Done, `hello.txt` on main, `factory stop`. The run cost $0.21 against the $0.50 cap. Two earlier passes failed for the reasons above and were wiped; their logs are saved.
- **Install and `factory` command, scenario 2:** fresh clone, `pnpm install`, `pnpm build` passed. `pnpm link --global ./packages/daemon` followed by `factory help` also worked, with PNPM_HOME set by hand in place of `pnpm setup`.
- **Error cases:** a second `factory start` is refused ("factoryd is already running"). A port already in use exits with `EADDRINUSE`. A project with no factory.yml or Backlog config is listed disabled with the reason in the log.
- **Criterion 2, prerequisites:** a grep of README.md for asdf, /Users/ and josh found nothing. Versions match `package.json`, `.tool-versions`, `backlog --version` (1.57.4) and `npm view backlog.md`.
- **Criterion 5, links:** the only link is the Backlog.md GitHub URL, taken from the npm package metadata. There are no relative links, and `docs/` does not exist.
- **Plan approval by moving the task to the active status:** checked by reading `runsApprovedByHand` in `watcher/evaluate.ts`. Not run.
- **Tests:** `pnpm typecheck` exit 0. Full `pnpm -r test` exit 0. Summary lines: web 32 files, 402 tests passed; core 46 files passed (1 skipped), 1109 tests passed (3 skipped); daemon 29 files, 297 tests passed.
- **Definition of done:** `systemArchitecture.md` needs no update because behavior did not change. `factory-design.md` needs no update because no README or docs open question exists and no deviation arose.
- **Cleanup:** the scratch factoryd was stopped and port 4850 is free. The user's factoryd on 4747 is still pid 15574.

Not verified:
- I skipped `corepack enable` and `pnpm setup` because they change shared shells. pnpm 10.17.1 was already installed.
- The clone URL is a `<repo-url>` placeholder.
- The final README prose edits (error-case paragraph, Documentation line) were not re-run. The command blocks were.
- The only `backlog task list` that ran with the corrected README text is the block 7 rerun, not a fresh pass.
Left: Nothing blocks merge. Later subtasks add the docs/ pages and list each one in the README Documentation index. The README does not name a minimum Node version because none was checked.
Evidence: quickstart-transcript.txt: every quick-start command run (README blocks 1 to 8) with its output, token redacted
quickstart-error-cases.txt: second start refused, port in use, and a project without factory.yml shown disabled
quickstart-final-task-file-and-git-log.txt: task file with status Done, git log graph showing the merge and close commits, hello.txt
quickstart-1-board-plan-to-approve-01-quickstart-1-board-plan-to-approve.png: Needs you strip cropped at "Plan to approve" (full page in the -full.png file next to it)
quickstart-2-task-page-plan-to-approve-01-quickstart-2-task-page-plan-to-approve.png: task page header and Plan to approve heading (full page in the -full.png file next to it)
quickstart-3-board-ready-for-review-01-quickstart-3-board-ready-for-review.png: Needs you strip cropped at "Ready for review" (full page in the -full.png file next to it)
quickstart-4-task-page-ready-for-review-01-quickstart-4-task-page-ready-for-review.png: full task page with the evidence page, steps and diff at Ready for review
quickstart-5-board-after-merge-01-quickstart-5-board-after-merge.png: board after the merge, task in Done
quickstart-1 to quickstart-5 .aria.txt, .html and .log files: ARIA snapshots, HTML and PASS/FAIL logs for each screenshot
clean-clone-install-and-build.log: fresh clone, pnpm install and pnpm build, exit 0
clean-clone-link-factory-command.log: `pnpm link --global` and `factory help` from the clone, exit 0
readme-link-and-privacy-check.log: link check, docs/ absent, README paths exist, grep for asdf, /Users/ and josh finds nothing
typecheck.log: `pnpm typecheck`, exit 0
full-test-run.log: full `pnpm -r test`, exit 0, with the summary lines
failed-attempts/1-haiku-alias-plan-schema-failure/: transcript and factoryd log from the first pass, which blocked at plan on the `haiku` alias
failed-attempts/2-verify-needs-guidance/: transcript and factoryd log from the second pass, which blocked at verify with no CLAUDE.md

Review of run 94 by opus: nothing blocks merging
The README meets all five acceptance criteria. Its claims about the CLI and engine match the code: approve on plan and result, the ANTHROPIC_API_KEY removal, the verify guidance check, the defaults, the branch and worktree names, and the error messages. Nothing blocks the merge. The follow-ups: the README points readers to an empty Documentation section for factory.yml settings, the command table says `factory approve` waits for a merge even when it only approves a plan, and verify substituted `factory open --print` and a temporary PNPM_HOME for two commands the README gives.

Evidence for run 94: 12 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.1?run=94
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T15:47:09Z

---

executor: factory
run: 89
plan: waiting for approval

---

author: factory
created: 2026-12-14T15:56:08Z

---

executor: factory
run: 89
plan: approved by web

---

author: factory
created: 2026-12-14T15:56:10Z

---

executor: factory 1522961-dirty
run: 89
starting: implement

---

author: factory
created: 2026-12-14T16:18:38Z

---

executor: factory
run: 89
blocked: verify
reason: failing tests listed in testRun.failures do not appear in the transcript: packages/daemon src/engine-host.test.ts > factoryd run engine > approves the plan when the operator moves the task to the active status by hand, then claims and implements

---

author: factory
created: 2026-12-14T18:08:18Z

---

executor: factory
run: 89
resumed by: web
from step: verify

---

author: factory
created: 2026-12-14T18:08:53Z

---

executor: factory
run: 89
blocked: verify
reason: failing tests listed in testRun.failures do not appear in the transcript: FAIL  src/engine-host.test.ts > factoryd run engine > approves the plan when the operator moves the task to the active status by hand, then claims and implements

---

author: factory
created: 2026-12-14T21:04:21Z

---

executor: factory
run: 89
aborted by: web
retry: run 2 queued

---

author: factory
created: 2026-12-14T21:05:12Z

---

executor: factory
run: 94
plan: waiting for approval

---

author: factory
created: 2026-12-14T23:02:42Z

---

executor: factory
run: 94
plan: approved by web

---

author: factory
created: 2026-12-14T23:02:44Z

---

executor: factory c7bf790-dirty
run: 94
starting: implement

---

author: factory
created: 2026-12-14T23:23:04Z

---

executor: factory
run: 94
blocked: verify
reason: the verify session did not return a valid report ([
  {
    "code": "custom",
    "path": [
      "walkthrough",
      0,
      "steps",
      1
    ],
    "message": "a walkthrough step needs exactly one of `frame` and `notObserved`"
  }
])

---

author: factory
created: 2026-12-15T20:25:56Z

---

executor: factory
run: 94
resumed by: web
from step: verify

---

author: factory
created: 2026-12-15T20:43:02Z

---

executor: factory
run: 94
merged: 373fa00ca345d40e85f07fda624cfd30bdedca2b
branch: feature/TASK-98
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 94 (branch factory/TASK-98.1-r2) into feature/TASK-98 as commit 373fa00ca345d40e85f07fda624cfd30bdedca2b.

Changed: Added README.md: opening paragraph and a five-step run outline, prerequisites table, install and build (including `pnpm link --global ./packages/daemon` for the `factory` command), a quick start, where state lives, a command table, an empty Documentation index between `docs-index` comment markers, and development commands. Added a README entry to _memory/basicTruths/repoStructure.md. Committed as 124862b. No code changes.

Running the quick start turned up four problems, and the README now covers each:
- `backlog config set statuses` is refused by the CLI, so the README edits `backlog/config.yml` with sed.
- The `haiku` model alias failed the plan step's structured output, so the README uses `claude-haiku-4-5` for implement and `sonnet` for review.
- Verify blocks the run when the project has no CLAUDE.md, AGENTS.md, skill or `verify.app.instructions`, so the demo project gets a CLAUDE.md.
- `backlog task list` has to run from inside the project, so that block now starts with `cd "$DEMO"`.
Verified: - **Quick start, criteria 3 and 4:** I ran each quick-start bash block extracted from README.md on a scratch FACTORY_HOME, project and port 4850. The substitutions were scratch paths, `factory open` changed to `factory open --print`, and `webPort: 4850` pre-written into config.yml as the README's port note describes. Final pass: Plan to approve, `factory approve 1`, Ready for review, `factory approve 1` merged, task Done, `hello.txt` on main, `factory stop`. The run cost $0.21 against the $0.50 cap. Two earlier passes failed for the reasons above and were wiped; their logs are saved.
- **Install and `factory` command, scenario 2:** fresh clone, `pnpm install`, `pnpm build` passed. `pnpm link --global ./packages/daemon` followed by `factory help` also worked, with PNPM_HOME set by hand in place of `pnpm setup`.
- **Error cases:** a second `factory start` is refused ("factoryd is already running"). A port already in use exits with `EADDRINUSE`. A project with no factory.yml or Backlog config is listed disabled with the reason in the log.
- **Criterion 2, prerequisites:** a grep of README.md for asdf, /Users/ and josh found nothing. Versions match `package.json`, `.tool-versions`, `backlog --version` (1.57.4) and `npm view backlog.md`.
- **Criterion 5, links:** the only link is the Backlog.md GitHub URL, taken from the npm package metadata. There are no relative links, and `docs/` does not exist.
- **Plan approval by moving the task to the active status:** checked by reading `runsApprovedByHand` in `watcher/evaluate.ts`. Not run.
- **Tests:** `pnpm typecheck` exit 0. Full `pnpm -r test` exit 0. Summary lines: web 32 files, 402 tests passed; core 46 files passed (1 skipped), 1109 tests passed (3 skipped); daemon 29 files, 297 tests passed.
- **Definition of done:** `systemArchitecture.md` needs no update because behavior did not change. `factory-design.md` needs no update because no README or docs open question exists and no deviation arose.
- **Cleanup:** the scratch factoryd was stopped and port 4850 is free. The user's factoryd on 4747 is still pid 15574.

Not verified:
- I skipped `corepack enable` and `pnpm setup` because they change shared shells. pnpm 10.17.1 was already installed.
- The clone URL is a `<repo-url>` placeholder.
- The final README prose edits (error-case paragraph, Documentation line) were not re-run. The command blocks were.
- The only `backlog task list` that ran with the corrected README text is the block 7 rerun, not a fresh pass.
Left: Nothing blocks merge. Later subtasks add the docs/ pages and list each one in the README Documentation index. The README does not name a minimum Node version because none was checked.

Review: nothing blocked merging. The README meets all five acceptance criteria. Its claims about the CLI and engine match the code: approve on plan and result, the ANTHROPIC_API_KEY removal, the verify guidance check, the defaults, the branch and worktree names, and the error messages. Nothing blocks the merge. The follow-ups: the README points readers to an empty Documentation section for factory.yml settings, the command table says `factory approve` waits for a merge even when it only approves a plan, and verify substituted `factory open --print` and a temporary PNPM_HOME for two commands the README gives.
<!-- SECTION:FINAL_SUMMARY:END -->
