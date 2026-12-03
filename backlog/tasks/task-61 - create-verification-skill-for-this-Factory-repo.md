---
id: TASK-61
title: create verification skill for this (Factory) repo
status: Done
assignee:
  - '@factory'
created_date: '2026-12-03T05:33:58Z'
updated_date: '2026-12-03T06:20:19Z'
labels: []
dependencies: []
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
use /create-verification-skill skill
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A project-local skill exists at .claude/skills/verify-factory/SKILL.md with YAML frontmatter (name: verify-factory, a description naming factoryd, its web app, CLI and HTTP API and when to use it) and the sections Launch, Doctor, Drive, Evidence, Cleanup and Helpers, each written against this repo's real commands, routes and selectors with no placeholders.
- [x] #2 Launch builds the checkout (pnpm -r build), creates a scratch FACTORY_HOME and a scratch Backlog.md project with factory.yml, picks a free port other than 4747, starts factoryd with factory start --detach, and defines ready as GET /api/projects answering 200 with the bearer token and the scratch project listed with watcher running.
- [x] #3 The skill refuses to run against the user's own instance: it stops when FACTORY_HOME is unset or resolves to ~/.factory, or when the chosen port is 4747 or already in use, and it never stops or restarts a factoryd it did not start.
- [x] #4 Doctor is one read-only helper that reports factoryd pid alive and matching factoryd.json, the running version against the checkout's git short sha, port ownership, API token validity, web app dist present, and the project's watcher state, and exits non-zero when any check fails.
- [x] #5 Drive uses headless Playwright in its own browser process (never the user's Chrome), signs in through the URL from factory open --print, and uses stable handles (routes, ARIA roles and labels, existing class names or data attributes from packages/web/src) taken from the code.
- [x] #6 Evidence section states the proof standards (real user path, action plus resulting state, side effects such as Backlog task files, store rows and git refs checked alongside the screen) and writes artifacts to a caller-chosen evidence folder outside the scratch home, defaulting to a named location that cleanup never deletes.
- [x] #7 Cleanup stops only the factoryd started by the skill (by the pid recorded at launch, then factory stop with the scratch FACTORY_HOME), removes the scratch home, project and worktrees, and leaves the evidence folder intact.
- [x] #8 Every helper script the skill ships is executable and its invocation is shown in SKILL.md.
- [x] #9 features/README.md indexes one file per user-facing feature, covering at least: board (lanes, columns, sort, Needs you strip), task page (detail, run summary, evidence panel, diff), runs view, answering an agent question (web reply and factory reply), Abort and Retry on a blocked run, and browser sign-in persistence across factory restart; each file has the H2s Sub-features, How to get to it (user POV), Driving it with Playwright, Gotchas.
- [x] #10 Feature files that need an agent run say how to get one (model, budget caps, task text) and its expected cost, or name the precondition they lack in Gotchas instead of weakening the journey.
- [x] #11 The skill was executed end to end once from a clean state: launch, doctor, drive the board feature and one feature that needs a real agent run (cheap model, capped budget, actual cost recorded), capture evidence, cleanup; after cleanup no factoryd from the run remains, the port is free, the scratch home and worktrees are gone, and the evidence files still exist; output and evidence paths are recorded in the task notes.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Follows ~/.claude/skills/create-verification-skill/SKILL.md (the generator skill the description names).

1. Interview the repo (no user questions unless blocked). Confirm from code, not memory notes alone:
   - Surfaces: web app served by factoryd (primary), factory CLI (start/stop/restart/open/reply/projects/worktrees), HTTP API under /api with bearer token from factoryd.json.
   - Start path: pnpm -r build, then node packages/daemon/dist/cli.js start --detach with FACTORY_HOME set; webPort from FACTORY_HOME/config.yml; session cookie via factory open --print.
   - Scratch project needs: git repo on main, backlog init, factory.yml (statusMap, trigger, baseBranch, models, budgets), registered with factory projects add.
   - Selectors: read packages/web/src/components (Board, TaskPage, TaskParts, BlockedActions, EvidencePanel, DiffView, runs view, reply form) for roles, labels and class names; note where a stable handle is missing.
   - Playwright: find which install is usable from a script (the asdf playwright shim, a global or npx package, cached chromium builds) and pick one; do not add a dependency to the workspace without asking.
   - Prior manual recipes to codify: _memory/knowledgeBase/evidence/TASK-47/round-3/live-demo.md, TASK-52/55 and TASK-58 live checks.
2. Check the checkout builds and starts as-is under a scratch home; fix or report before writing anything.
3. Write helpers in .claude/skills/verify-factory/scripts/, each executable with usage text:
   - launch.sh: guard (refuse FACTORY_HOME unset or ~/.factory, port 4747 or busy), build unless --no-build, create scratch home under a temp dir with config.yml (webPort, cheap model defaults), create scratch project with seed tasks covering board columns, register it, start detached, wait for ready, write a state file (home, project, port, pid, evidence dir).
   - doctor.sh: read-only checks listed in the acceptance criteria, non-zero on failure.
   - drive.mjs: Playwright helper that signs in with the factory open URL and exposes screenshot, DOM dump and API fetch steps to journey scripts, saving into the evidence folder.
   - cleanup.sh: stop the recorded pid via factory stop with the scratch home (SIGTERM to that pid only as fallback), remove scratch home, project and worktrees, keep evidence.
   Constants (port range, timeouts, default evidence dir, seed task text) at the top of each script.
4. Write SKILL.md: frontmatter, Launch, Doctor, Drive, Evidence, Cleanup, Helpers. Include agent-run guidance: trigger a run by setting a seed task to the ready status with assignee @factory, use a haiku model and small perRunUsd and perStepTurns caps, and state the rough cost seen.
5. Seed the feature map in features/ following ~/.claude/skills/create-verification-skill/references/feature-map-example/: README index plus board, task page, runs view, agent question reply, abort and retry, sign-in across restart.
6. Prove it: from a clean state run launch, doctor, drive the board feature (no agent spend), then drive one feature that needs a real agent run (agent question reply or Abort and Retry, whichever the seed task can reach most cheaply) on a haiku model with small perRunUsd and perStepTurns caps; capture evidence and record the actual cost; then cleanup. Confirm no stray process or port, scratch dirs and worktrees gone, evidence present. Run cleanup after every failed attempt. Record commands, output, cost and evidence paths in task notes.
7. Adversarial review with a subagent on a different model: a cold agent follows SKILL.md alone to drive a second feature (task page); fix whatever it trips on.
8. Definition of done: update repoStructure.md (new .claude/skills/verify-factory) and, if relevant, systemArchitecture.md; check factory-design.md for anything to reconcile (likely none, or a note that verify.app could later point at this skill); run pnpm -r test once and paste the summary line.
9. Tell the user about /maintain-verification-skill for keeping the feature map current.

Out of scope unless the user approves: wiring the skill into factory.yml verify.app or the verify step prompt, adding data-testid attributes to the web app, adding Playwright to the workspace.

## Run 15 verification plan

### Approach
The deliverable is a skill (markdown plus scripts), so the proof is running it: every script is exercised against a real factoryd on a scratch FACTORY_HOME, and the selectors and routes in the docs are checked against packages/web/src and packages/daemon/src. The user's own factoryd (pid in ~/.factory/factoryd.json, port 4747) is never stopped or driven; its pid is recorded before and after to show it was untouched.

### Per acceptance criterion
1. Skill file and sections: check frontmatter fields, the six H2s, and a grep for placeholder text (TODO, XXX, FIXME). Evidence: ac1-structure.log.
2. Launch: run launch.sh from a clean state. Confirm pnpm -r build ran, the scratch home and Backlog project exist with factory.yml, the port is not 4747, factory start --detach was used, and ready means GET /api/projects returns 200 with the bearer token and the scratch project listed with watcher "running". Evidence: launch-doctor.log, state file, API response.
3. Guards: run launch.sh with FACTORY_HOME exported as ~/.factory (and via a symlink), with port 4747 forced, and with a busy port; each must exit non-zero and start nothing. Run cleanup.sh against a state file whose pid is not ours and confirm it refuses to signal. Evidence: guards.log.
4. Doctor: run it healthy (exit 0), then break one thing at a time (wrong pid and port through a copied state file, missing dist) and confirm non-zero exit and which check failed. Confirm it writes nothing (file hash before and after). Evidence: launch-doctor.log.
5. Drive: headless Playwright with its own browser process; sign-in via the URL from factory open --print; selectors cross-checked by grep against components. Evidence: screenshots and ARIA snapshots.
6. Evidence section: read-through for the proof standards; the board journey runs with the default evidence dir, which is outside the scratch home. Evidence: skill-run-evidence/.
7. Cleanup: no factoryd with the scratch home remains, port free, scratch home/project/worktrees gone, evidence dir intact, the user's factoryd pid unchanged. Evidence: cleanup-postchecks.log, final-cycle.log.
8. Helpers: ls -l shows the executable bit; each invocation in SKILL.md is run at least once; --help prints usage.
9. Feature map: README index plus one file per listed feature with the four H2s (scripted check). The board, task page, runs view, blocked-run (Abort and Retry) and sign-in persistence journeys are run for real; sign-in persistence restarts the scratch factoryd.
10. Agent-run features: the question reply and Abort/Retry files say how to get a run (haiku model, small caps, the "operator's decision" task text, a failing worktree.setup for a blocked run) with cost, or name the missing precondition in Gotchas.
11. End-to-end run from a clean state: launch, doctor, journeys, evidence, cleanup, post-cleanup checks. Output and evidence paths are reported in the final summary for the task notes.

### Edge cases
- A port picked at random can be taken between the check and the start; launch guards the port again right before starting.
- Build failure or factoryd not ready within the timeout: launch copies the logs to the evidence folder, calls cleanup and exits non-zero.
- Re-running launch while a state file exists: it refuses.
- Cleanup after every failed attempt.

### Regression checks
- pnpm -r test once at the end (summary saved in pnpm-test.log). No source is changed, so typecheck is unaffected and was not run separately.
- Git status shows only .claude/skills/verify-factory and _memory changes.
- The user's factoryd is still alive on 4747 with the same pid.

### Definition of done
1. Re-read repoStructure.md and systemArchitecture.md. Update repoStructure.md for the new skill directory; systemArchitecture.md needs none.
2. Check factory-design.md for the verification skill section; add a note that the repo has the skill.
3. pnpm -r test summary saved in pnpm-test.log.

### Adversarial review
A subagent on a different model (haiku) follows SKILL.md alone to drive the task page journey. Its result is saved as cold-review.md and what it tripped on is fixed.

### Changes to the plan
- Run-time changes: the Python Playwright package replaced the planned drive.mjs. The "FACTORY_HOME unset" guard applies to doctor, cleanup and drive (they load the home from the state file); launch creates its own scratch home.
- Added checks: the agent-question journey was run live for about $0.21; agent-question-cli, a change-producing run for the task page's diff and evidence, and a browser view of a runs row in the blocked state were not run.
- The first doctor read-only check and dist-missing test were redone after fixing a broken xargs and an unwired override; both runs are in launch-doctor.log.

<!-- factory:end run 15 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 780304f4-142c-40c9-8a74-30748e678d42:
Changed: Added the project skill `.claude/skills/verify-factory/`. `SKILL.md` has Launch, Doctor, Drive, Evidence, Cleanup and Helpers. `scripts/` holds `lib.sh`, `launch.sh`, `seed-project.sh`, `doctor.sh`, `cleanup.sh`, `seed-agent-task.sh` and `drive.py`, all executable with `--help` and their invocations shown in SKILL.md. `features/` holds `README.md` plus board, task-page, runs-view, agent-question-reply, abort-and-retry and signin-persistence, each with the four required H2s.

Other files: `_memory/basicTruths/repoStructure.md` lists the new skill directory, and `_memory/knowledgeBase/designs/factory-design.md` gets a two-line note that the repo now has this skill and `verify.app` does not point at it. `systemArchitecture.md` needs no update because nothing in the runtime changed. No web, daemon or core source was edited. Commits: ec70406 and 1194479.

Deviations from the plan:
- `drive.py` uses the Python `playwright` package (asdf python, chromium 1179 in the ms-playwright cache) instead of `drive.mjs`. Node `playwright-core` is not reachable from the workspace, and the skill must not add a dependency to it.
- `launch.sh` always creates and exports its own scratch `FACTORY_HOME`, so an unset `FACTORY_HOME` is not a stop condition for launch. It refuses when an exported value resolves to `~/.factory` (symlinks included). Doctor, cleanup and drive load the home from the state file and refuse `~/.factory` or port 4747. SKILL.md tells agents never to run the CLI without the scratch home.
- Added `seed-project.sh` and `seed-agent-task.sh`, which the plan did not list. `seed-agent-task.sh blocked` makes a blocked run for $0.00. `seed-agent-task.sh question` spends agent money.
- Added journeys beyond the board: task-page, runs, signin-persistence, blocked-run, agent-question and agent-question-cli.
- Added `snap` and `api` subcommands to `drive.py`.
Verified: Test run:
- `pnpm -r test` passed: web 184, core 455 (2 skipped), daemon 164. Exit 0.

End-to-end run from a clean state (build, launch, doctor, journeys, cleanup):
- Launch reached ready: `GET /api/projects` returned 200 with the token and `vf-demo` listed with watcher running.
- Doctor passed all 7 checks. It exits 1 on a wrong pid, wrong port and a missing dist, and a hash of the files before and after a doctor run is identical.
- The board, task-page, runs, blocked-run and signin-persistence journeys passed. Blocked-run exercised Retry (run 2 created, run 1 aborted) and Abort. Signin-persistence restarted factoryd (new pid, same browser still signed in, fresh browser sees a 401 banner).
- After cleanup: scratch pid dead, port free, scratch root and state file gone, 40 evidence files still there. My own factoryd processes stopped. The user's factoryd (pid 96324, port 4747) kept the same pid throughout.
- A final cycle on the committed scripts (launch, doctor, task-page journey, cleanup) passed the same post-cleanup checks.

Guards:
- Launch refused for `FACTORY_HOME=~/.factory`, a symlink to it, port 4747 and a busy port. After a fix, refused launches leave no directories behind.
- Cleanup refused to signal a pid that was not the scratch daemon's.
- Doctor and cleanup refused a state file naming `~/.factory`.

Agent run:
- The `agent-question` journey passed: the run reached awaiting-human after 28 s and $0.09, the Needs you strip listed it, and the web reply moved the run to implement. I tore it down mid-verify at about $0.21 total.

Review:
- A cold haiku subagent drove the task-page journey from SKILL.md alone and passed. I fixed the 3 doc points it raised. It also printed the user's `factoryd.json`, so SKILL.md now says not to read that file.

Failures along the way, all fixed:
- `backlog init` rejected `--agent-instructions none` combined with `--integration-mode none`.
- Setup errors were hidden inside a subshell.
- `snap` waited for network idle, which never happens because of the event stream.
Left: Not run, with reasons:
- `agent-question-cli` was not run. It needs a second paid question run (about $0.1 to $0.2 more).
- The run-dependent task-page parts (run summary, evidence panel, diff with a real change) were not run. The recipe is written and priced at $0.2 to $0.5, and the question run only showed the empty Diff, the evidence file list and the steps table. This is stated in task-page.md Gotchas.
- A runs-view row in the `blocked` state was seen through the API only. The two aborted rows were checked in the browser.
- The task notes should record the paths from this run: the evidence folder, the run's own evidence at `/tmp/verify-factory/evidence/20261202-215654-32894` (40 files, copied to `skill-run-evidence/`) and the final cycle's at `/tmp/verify-factory/evidence/20261202-215914-92469` (copied to `skill-run-evidence-final/`).
- Not done, out of scope: wiring the skill into `factory.yml` `verify.app` or the verify prompt, adding `data-testid` attributes, adding Playwright to the workspace.
- For you: `/maintain-verification-skill` keeps the feature map current as the web app changes. A fresh machine would need `pip install playwright` and `playwright install chromium`; I did not test that.
Evidence: verification-plan.md: the plan saved before any edit
baseline-build.log: pnpm install and pnpm -r build of the checkout before changes (exit 0)
ac1-structure.log: script permissions, H2 headings of every feature file and SKILL.md, placeholder grep
guards.log: refusals for ~/.factory, a symlink to it, port 4747 and a busy port; cleanup refusing a foreign pid; state naming the user's instance; the user's pid before and after
launch-doctor.log: launch with build, doctor passing, read-only check, doctor failing cases, and the redone read-only and missing-dist checks
journeys.log: board, task-page, runs, blocked-run (Retry then Abort) and signin-persistence journeys, with store rows and git branches and worktrees
cleanup-postchecks.log: cleanup output; scratch pid dead, port free, scratch root and state file gone, 40 evidence files kept, user's factoryd alive
final-cycle.log: launch, doctor, task-page journey, cleanup and post-checks on the committed scripts
cold-review.md: result of the cold haiku subagent and the doc fixes it caused
pnpm-test.log: full pnpm -r test run (web 184, core 455 passed and 2 skipped, daemon 164; exit 0)
skill-run-evidence/: the first full run's artifacts (40 files): PNGs, ARIA snapshots, JSON bodies and logs for the board, task-page, runs, blocked-run and signin-persistence journeys
skill-run-evidence-final/: the final cycle's artifacts (8 files): task-page journey output and a runs-view snap
Plan file: saved before the first commit

Evidence for run 15: 16 pass, 2 fail
Failing: DoD 1, DoD 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-61?run=15
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-03T05:44:45Z

---

executor: factory 67b6130-dirty
run: 15
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added the project skill .claude/skills/verify-factory/: SKILL.md (Launch, Doctor, Drive, Evidence, Cleanup, Helpers), executable helper scripts (launch, doctor, cleanup, seed-project, seed-agent-task, drive.py using Python Playwright) and a features/ map with board, task page, runs view, agent question reply, abort and retry, and sign-in persistence. Factory run 15 implemented and verified it end to end against a scratch factoryd, including a live haiku agent-question run ($0.045 at the reply point); pnpm -r test passed (core 455 with 2 skipped, daemon 164, web 184). User approved; merged to main as f9da266 (git merge --no-ff factory/TASK-61-r1).

Known gaps the user accepted: launch.sh does not stop on an unset FACTORY_HOME (it always makes its own scratch home and refuses ~/.factory), which differs from the wording of acceptance criterion 3. SKILL.md cost figures ($0.09 and $0.21) are higher than the $0.045 verify saw. agent-question-cli, the run-dependent task page panels and a blocked runs row in the browser were not exercised; the feature files' Gotchas say so. A fresh machine needs pip install playwright and playwright install chromium.
<!-- SECTION:FINAL_SUMMARY:END -->
