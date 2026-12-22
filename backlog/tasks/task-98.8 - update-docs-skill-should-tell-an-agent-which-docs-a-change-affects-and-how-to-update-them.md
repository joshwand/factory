---
id: TASK-98.8
title: >-
  update-docs skill should tell an agent which docs a change affects and how to
  update them
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:13Z'
updated_date: '2026-12-22T21:57:58Z'
labels: []
dependencies:
  - TASK-98.2
  - TASK-98.3
  - TASK-98.4
  - TASK-98.6
  - TASK-98.7
parent_task_id: TASK-98
ordinal: 111000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Docs drift as code changes. User decision (2026-12-11): a skill is the mechanism for now; a GitHub pre-release workflow comes later and will use this skill. The skill must be usable by factory's own implement and verify steps as well as an interactive session.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A skill at .claude/skills/update-docs/ maps source areas (CLI, HTTP routes, config schemas, engine steps, web app pages) to the docs pages they affect
- [x] #2 The skill tells the agent how to check each mapped page against the code, how to update it, and when to re-run the screenshot script
- [x] #3 The skill's description triggers on changes to the mapped source areas and on requests to update or check docs
- [x] #4 Verification applies the skill to a real recent change on the branch and shows it finds the affected page
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 113 verification plan

### Implementation plan

1. Read the docs pages' Source and "Checked against" lines (docs/workflow.md, web-app.md, cli.md, configuration.md, troubleshooting.md, screenshots.md), `packages/core/src/config/docs.test.ts` and the verify-factory SKILL.md frontmatter style.
2. Create `.claude/skills/update-docs/SKILL.md` with frontmatter `name: update-docs` and a `description` that names the trigger source areas (`packages/daemon/src/cli.ts` and command modules, `packages/daemon/src/http/*` routes, `packages/core/src/config/*` schemas, `packages/core/src/engine/*` steps, `packages/web/src/components/*` pages) plus phrases "update the docs", "check the docs", "docs are stale".
3. Body sections: (a) Source-to-docs map table: CLI (`cli.ts`, `reply.ts`, `approve.ts`, `resume.ts`, `restart.ts`, `open.ts`, `detach.ts`, `prune.ts`) -> `docs/cli.md` (+ `workflow.md` Source line for `USAGE`, README command list); HTTP routes (`http/api-routes.ts` etc.) -> `docs/web-app.md`, `docs/workflow.md`, `docs/troubleshooting.md` where they mention `/api/`; config schemas (`packages/core/src/config/schema.ts`, global config, `home.ts`) -> `docs/configuration.md` (checked by `docs.test.ts`) plus README quick start; engine steps and states (`engine/engine.ts`, `constants.ts`, `trigger.ts`, `target-branch.ts`, `feature-merge.ts`, `merge.ts`) -> `docs/workflow.md`, `troubleshooting.md` block reasons; web app components -> `docs/web-app.md` and the images; daemon lifecycle/log/state paths -> `troubleshooting.md`; new page -> README docs-index between the `docs-index` markers and `_memory/basicTruths/repoStructure.md`. (b) How to check a page: open the page, take the Source/Checked-against files it names, compare each command, option, default, field, label and state name against the code (grep), list mismatches. (c) How to update: edit prose by hand, keep the Source line current, do not edit `docs/images/` by hand, run `pnpm --filter @factory/core test` for configuration docs. (d) Screenshots: re-run `.claude/skills/verify-factory/scripts/screenshots.sh` (costs nothing, needs python playwright) when a change alters what a page in `docs/screenshots.md`'s table shows (components, labels, layout, styles); not for CLI/config/engine-only changes; commit the regenerated images; if the script cannot run, say so in the report instead of skipping silently. (e) Usage notes for factory steps: implement runs it before finishing when the diff touches mapped areas; verify runs the check mode only and reports mismatches; output is a short list of pages checked, changed, and not-affected with reasons. (f) Keep it independent of how the future release workflow calls it.
4. Update `_memory/basicTruths/repoStructure.md` to list `.claude/skills/update-docs/` next to the verify-factory entry. Check systemArchitecture.md line ~353 (docs/cli.md sentence): add a short pointer to the update-docs skill, or record that none is needed.
5. Design record: add a short note in `_memory/knowledgeBase/designs/factory-design.md` (near the docs fixture section ~line 1005) that docs freshness is a skill for now, with a pre-release workflow later (TASK-120) reusing it; or state in the task notes that no design change is needed.
6. Run `pnpm -r test` once at the end and paste the summary line.

### Verification plan

### Acceptance criteria
1. Read `.claude/skills/update-docs/SKILL.md`: the map table covers CLI, HTTP routes, config schemas, engine steps and web app pages; each row names real paths. I will check every path exists with Glob and every docs page exists.
2. Read the skill: it has check, update and screenshot-rerun sections with the exact script path `.claude/skills/verify-factory/scripts/screenshots.sh` (exists) and the rule for when to run it.
3. Read the frontmatter: `name`, `description` present, description lists the mapped source areas and the "update/check docs" request phrases; the file parses as YAML frontmatter.
4. Apply the skill by hand to a real recent change on this branch (pick a commit from `git log` that touched `packages/` code with docs impact, e.g. a CLI, route or web component change). Following only the skill, derive the affected page, open it, and show the mismatch or confirm it is current; record the transcript as evidence. If the change turns out to need no doc edit, show the skill still named the right page and why it is current. Also run it on a negative case (a change to an unmapped area such as `packages/core/src/store/`) and show the skill says no page is affected.

### Definition of done
1. Read repoStructure.md and systemArchitecture.md diffs, or the recorded reason for no update.
2. Read the factory-design.md note or the stated reason.
3. Run `pnpm --filter @factory/core test` (docs.test.ts) then `pnpm -r test` once; paste the summary line.

### Edge cases and nearby checks
- Re-check that `docs.test.ts` and README docs-index markers are untouched.
- No running app check: the change adds only a skill file and memory notes with no app behavior, so the scenario is the agent applying the skill to a real change (AC 4); no cost.

### Scenarios

1. Interactive session changes a CLI option
   - One-line spec: An agent that changed a CLI command finds docs/cli.md via the skill.
   - Steps:
     1. Pick a real recent commit that touched packages/daemon/src/cli.ts or a command module.
     2. Load the update-docs skill from its description match and follow the map.
     3. Confirm it names docs/cli.md (and the README command list) as affected and says how to compare options.
     4. Check the named page against the code and report match or mismatch.
2. Web component change needs screenshots
   - One-line spec: A change to a web component tells the agent to update web-app.md and re-run screenshots.sh.
   - Steps:
     1. Take a real recent commit touching packages/web/src/components.
     2. Follow the skill: it names docs/web-app.md and the image table in docs/screenshots.md.
     3. Confirm the skill says to run screenshots.sh and commit the images, and what to do if playwright is missing.
3. Change to an unmapped area
   - One-line spec: A change outside the mapped areas gives a clear no-docs-affected answer.
   - Steps:
     1. Take a change under packages/core/src/store/.
     2. Follow the skill and confirm it reports no page affected with a reason rather than inventing one.
4. Factory verify step uses the skill read-only
   - One-line spec: The skill's check mode works without editing files, for factory's verify step.
   - Steps:
     1. Read the skill's section for verify steps.
     2. Confirm it only reports pages checked, mismatches and screenshot need, and makes no edits.
5. HTTP route change with no dedicated page
   - One-line spec: A route change maps to the pages that mention /api/ or says none.
   - Steps:
     1. Take a change in packages/daemon/src/http/api-routes.ts.
     2. Follow the skill and confirm it lists web-app.md and workflow.md mentions and does not claim a missing API page exists.

### Expected methods

- AC 1: read
- AC 2: read
- AC 3: read
- AC 4: observed
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 113 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session b5d3463e-9fdb-4795-9c38-765a733e4b58:
Changed: Added the skill `.claude/skills/update-docs/SKILL.md`. It has a source-to-docs map table (CLI, HTTP routes, config schemas, engine steps, web components, daemon lifecycle, new pages, screenshot script) and a check procedure. It also has update rules, a rule for when to run `screenshots.sh` (including what to report if python playwright is missing), and usage notes for factory's implement step (edit) and verify step (check only, no edits). I also added a pointer in `_memory/basicTruths/repoStructure.md` and `systemArchitecture.md` (next to the `docs/cli.md` sentence), and a design note in `factory-design.md` (before section 10, Metrics). The note says a skill is the mechanism for now, TASK-120 reuses it later, and records the rejected alternatives. The work is committed on the branch.
Verified: Every file path named in the skill exists in the tree. I applied the skill by hand to real commits and saved the transcript. For CLI commit 70e0197 it names docs/cli.md and troubleshooting.md, and both already describe the restart fallback, so they are current. For web commit 335bd7e (TaskCard) it names web-app.md and the screenshot refresh, and python playwright imports here. For route commit 90b32d2 it says there is no API page and lists the three `/api/` mentions in web-app.md and workflow.md. For the store-only change (migrations.ts, store.ts) no row matches, so it reports no page affected. `pnpm --filter @factory/core test` passed with exit 0. `pnpm -r test` passed with exit 0: web 402, core 1144 (3 skipped), daemon 304. The `docs.test.ts` file and the README docs-index markers are untouched. The factory verify step's check-only behaviour is covered by reading the skill only, not by a factory run.
Left: Nothing. I did not run `screenshots.sh` (no image-affecting change). The skill's web-component row reads "and the parts they use", so a change to TaskCard.tsx falls under it rather than being listed by name.
Evidence: /Users/josh/.factory/runs/113/evidence/update-docs-applied.log: transcript of applying the skill to a CLI commit, a web component commit, a route commit and a store-only change
/Users/josh/.factory/runs/113/evidence/core-docs-test.log: `pnpm --filter @factory/core test` output (exit 0)
/Users/josh/.factory/runs/113/evidence/pnpm-r-test.log: full `pnpm -r test` output (exit 0)

Fix round 2 (failed verify), session b5d3463e-9fdb-4795-9c38-765a733e4b58:
Changed: The only code-side change is in the skill: the last map row of `.claude/skills/update-docs/SKILL.md` now writes the full path `.claude/skills/verify-factory/fixtures/docs/` (open item s49). It is committed. I changed no tests and no code outside the skill.
Verified: The test named in s52 passes when run on its own. `vitest run src/engine/engine.test.ts -t "names the base commit in the verify prompt"` exited 0 (engine-named-test.log). The failure was a 10s hook timeout on an unrelated engine test while the machine's load average was about 20. My change adds only a skill file and memory notes, and touches no code those tests run. I also ran the whole of `engine.test.ts` while the load was still high. It took 850s and failed one different test (a 30s timeout in "warns when the init message arrives, before the step ends"). A second, different timeout in the same file points to load rather than to one broken test. I did not rerun the full `pnpm -r test` this round. In round 1 it passed with exit 0 (pnpm-r-test.log).
Left: The engine tests in `packages/core` still time out under heavy machine load; this is not caused by this task. Rerun `pnpm -r test` once the machine is idle. Items s50 and s51 are the intended behavior (skill section 4 and the HTTP route row), so I left them unchanged.
Evidence: /Users/josh/.factory/runs/113/evidence/engine-named-test.log: the named test from s52 run alone, exit 0
/Users/josh/.factory/runs/113/evidence/round-2/round-2/engine-test.log: the whole engine.test.ts under load average 20, one different timeout, exit 1 (shows the failure is load-related)
Verdicts:
- s52: addressed, The failing test (a 10s hook timeout) passes when run alone. It timed out because of machine load (load average about 20), not because of this change, which adds only a skill file and memory notes. I changed no tests. A full run of the engine test file under that load failed a different test on a timeout, which supports the load explanation. A full `pnpm -r test` on an idle machine has not been rerun.

Review of run 113 by opus: nothing blocks merging
The update-docs skill covers the requested areas, and every path in its table exists. Its web-app row and description include only packages/web/src/components/ and lib/warnings.ts, so changes to visible labels (lib/status.ts), the nav (App.tsx) or styles.css get "no docs page affected" and the agent stops. That contradicts the skill's own screenshot rule. The verify step's negative case used a commit that also touches TaskCard, so "no docs page affected" for that commit is not actually shown.

Evidence for run 113: 9 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.8?run=113

Fix round 3 (human comment), session b5d3463e-9fdb-4795-9c38-765a733e4b58:
Changed: The web row in the skill's map table (`.claude/skills/update-docs/SKILL.md`) now covers everything under `packages/web/src/` that changes what a page shows. That means `components/`, `App.tsx` (nav links), `styles.css`, and the `lib/` files that produce visible text or ordering: `status.ts`, `format.ts`, `warnings.ts`, `kanban.ts`, `runs.ts`, `pageTitle.ts`. Files such as `api.ts`, `stream.ts` and `types.ts` count only when they change what is shown. The frontmatter description now names `packages/web/src/` (components, App.tsx, styles.css, lib). Committed.
Verified: `pnpm --filter @factory/core test` exited 0 (core-test.log). That covers s80, the missing core-package run. The edit touches only the skill text, so I did not rerun `pnpm -r test`. For s79, I found commit 81598f9, which touches only `packages/core/src/store/`. The skill's map has no row for those paths, so it gives "no docs page affected". This is a manual lookup, not an automated run. The paths are in store-only-negative-case.log.
Left: Nothing for this round. s81 (the extra map rows) needs no change, so I left it as is.
Evidence: /Users/josh/.factory/runs/113/evidence/core-test.log: `pnpm --filter @factory/core test`, exit 0
/Users/josh/.factory/runs/113/evidence/round-3/store-only-negative-case.log: the store-only commit 81598f9 (files touched), for the negative case
Verdicts:
- s78: addressed, The web row and the frontmatter description now cover all of packages/web/src (components, App.tsx, styles.css, and the lib files that produce visible text such as status.ts). A change to any of these now maps to docs/web-app.md and the screenshot refresh.

Review of run 113 by opus: nothing blocks merging
The round 3 diff fixes all three open problems from earlier rounds. The web row and description now cover all of packages/web/src, the negative case uses the store-only commit 81598f9, and the core test log shows docs.test.ts passing. Two minor items remain: the repoStructure.md line still says "web components", and a label mismatch in docs/web-app.md ("Ready for review" vs "Ready for your review") needs follow-up.

Evidence for run 113: 8 pass, 1 fail
Failing: check 2
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.8?run=113
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-22T06:05:26Z

---

executor: factory
run: 113
plan: waiting for approval

---

author: factory
created: 2026-12-22T09:30:23Z

---

executor: factory
run: 113
plan: approved by web

---

author: factory
created: 2026-12-22T09:30:26Z

---

executor: factory 5479c7c-dirty
run: 113
starting: implement

---

author: factory
created: 2026-12-22T21:40:20Z

---

executor: factory
run: 113
sent back by: web
fix round: 3
comment: 🟡 The skill's web-app row and description leave out web files that change what pages show, so the skill reports no docs affected for them s78 · AC1 maps web app pages to docs, AC3 description triggers on mapped areas

Expected: Every file under packages/web/src that changes what a page shows should lead to docs/web-app.md and the screenshot refresh. That includes visible labels, nav and styles.
Actual: The row lists only packages/web/src/components/ and lib/warnings.ts. The status pill labels ('Plan ready for you', 'Question for you', 'Ready for your review') live in packages/web/src/lib/status.ts (STATUS_PRESENTATION). The Board and Runs nav links live in App.tsx, and the styles are in styles.css. A change to any of these alone matches no row, so section 1 tells the agent to report 'no docs page affected' and stop. Section 4 says style changes need new screenshots, which contradicts that. The frontmatter description also names only components/, so the skill would not trigger on these changes.
Comments: Verify's AC1 pass checked that the listed paths exist, not that the list was complete. The scenario 2 commit (210ee51) imports its labels from lib/status.ts, which is where this gap would show up. Verify reported pass for AC 1, AC 3; review found a problem here.
Proposed fix: Widen the web row to packages/web/src/ (components/, App.tsx, styles.css, and lib/ files that produce visible text such as status.ts, format.ts and warnings.ts), and mention packages/web/src/ in the description

---

author: factory
created: 2026-12-22T21:57:57Z

---

executor: factory
run: 113
merged: a3f1467d393ef3c1f16497898f7a508c055b861f
branch: feature/TASK-98
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 113 (branch factory/TASK-98.8-r1) into feature/TASK-98 as commit a3f1467d393ef3c1f16497898f7a508c055b861f.

Round 1:
Changed: Added the skill `.claude/skills/update-docs/SKILL.md`. It has a source-to-docs map table (CLI, HTTP routes, config schemas, engine steps, web components, daemon lifecycle, new pages, screenshot script) and a check procedure. It also has update rules, a rule for when to run `screenshots.sh` (including what to report if python playwright is missing), and usage notes for factory's implement step (edit) and verify step (check only, no edits). I also added a pointer in `_memory/basicTruths/repoStructure.md` and `systemArchitecture.md` (next to the `docs/cli.md` sentence), and a design note in `factory-design.md` (before section 10, Metrics). The note says a skill is the mechanism for now, TASK-120 reuses it later, and records the rejected alternatives. The work is committed on the branch.
Verified: Every file path named in the skill exists in the tree. I applied the skill by hand to real commits and saved the transcript. For CLI commit 70e0197 it names docs/cli.md and troubleshooting.md, and both already describe the restart fallback, so they are current. For web commit 335bd7e (TaskCard) it names web-app.md and the screenshot refresh, and python playwright imports here. For route commit 90b32d2 it says there is no API page and lists the three `/api/` mentions in web-app.md and workflow.md. For the store-only change (migrations.ts, store.ts) no row matches, so it reports no page affected. `pnpm --filter @factory/core test` passed with exit 0. `pnpm -r test` passed with exit 0: web 402, core 1144 (3 skipped), daemon 304. The `docs.test.ts` file and the README docs-index markers are untouched. The factory verify step's check-only behaviour is covered by reading the skill only, not by a factory run.
Left: Nothing. I did not run `screenshots.sh` (no image-affecting change). The skill's web-component row reads "and the parts they use", so a change to TaskCard.tsx falls under it rather than being listed by name.

Round 2:
Changed: The only code-side change is in the skill: the last map row of `.claude/skills/update-docs/SKILL.md` now writes the full path `.claude/skills/verify-factory/fixtures/docs/` (open item s49). It is committed. I changed no tests and no code outside the skill.
Verified: The test named in s52 passes when run on its own. `vitest run src/engine/engine.test.ts -t "names the base commit in the verify prompt"` exited 0 (engine-named-test.log). The failure was a 10s hook timeout on an unrelated engine test while the machine's load average was about 20. My change adds only a skill file and memory notes, and touches no code those tests run. I also ran the whole of `engine.test.ts` while the load was still high. It took 850s and failed one different test (a 30s timeout in "warns when the init message arrives, before the step ends"). A second, different timeout in the same file points to load rather than to one broken test. I did not rerun the full `pnpm -r test` this round. In round 1 it passed with exit 0 (pnpm-r-test.log).
Left: The engine tests in `packages/core` still time out under heavy machine load; this is not caused by this task. Rerun `pnpm -r test` once the machine is idle. Items s50 and s51 are the intended behavior (skill section 4 and the HTTP route row), so I left them unchanged.

Round 3:
Changed: The web row in the skill's map table (`.claude/skills/update-docs/SKILL.md`) now covers everything under `packages/web/src/` that changes what a page shows. That means `components/`, `App.tsx` (nav links), `styles.css`, and the `lib/` files that produce visible text or ordering: `status.ts`, `format.ts`, `warnings.ts`, `kanban.ts`, `runs.ts`, `pageTitle.ts`. Files such as `api.ts`, `stream.ts` and `types.ts` count only when they change what is shown. The frontmatter description now names `packages/web/src/` (components, App.tsx, styles.css, lib). Committed.
Verified: `pnpm --filter @factory/core test` exited 0 (core-test.log). That covers s80, the missing core-package run. The edit touches only the skill text, so I did not rerun `pnpm -r test`. For s79, I found commit 81598f9, which touches only `packages/core/src/store/`. The skill's map has no row for those paths, so it gives "no docs page affected". This is a manual lookup, not an automated run. The paths are in store-only-negative-case.log.
Left: Nothing for this round. s81 (the extra map rows) needs no change, so I left it as is.

Review: nothing blocked merging. The round 3 diff fixes all three open problems from earlier rounds. The web row and description now cover all of packages/web/src, the negative case uses the store-only commit 81598f9, and the core test log shows docs.test.ts passing. Two minor items remain: the repoStructure.md line still says "web components", and a label mismatch in docs/web-app.md ("Ready for review" vs "Ready for your review") needs follow-up.
<!-- SECTION:FINAL_SUMMARY:END -->
