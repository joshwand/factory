---
id: TASK-91
title: >-
  verify-factory skill should get a scratch run through plan approval and verify
  to review
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T02:46:37Z'
updated_date: '2026-12-11T03:35:10Z'
labels:
  - verify-factory
dependencies:
  - TASK-66
references:
  - .claude/skills/verify-factory/SKILL.md
ordinal: 90000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
While live-checking TASK-82.4 (run 48), an agent following the verify-factory skill could not get a scratch run to the review step as documented. Every run parks at awaiting-plan and the skill never says so or how to approve. The seeded scratch project has no CLAUDE.md, AGENTS.md, verification skill or verify.app.instructions, so the verify step blocks with "the repo gives verify no documented way to drive the real app". The agent worked around both by approving with `factory approve` and committing a CLAUDE.md to the scratch main, then using Retry. The turn cap being too low is tracked separately in TASK-66. Evidence: ~/.factory/runs/48/evidence/live-review/ (scratch-CLAUDE.md, screenshots 01-05).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 SKILL.md should say that each scratch run waits for plan approval, and show how to approve it from the CLI and from the web app
- [x] #2 The seeded scratch project should carry the verify guidance factory needs, so a seeded agent task passes verify without manual edits
- [x] #3 One seeded agent task should go from Up Next through plan approval, implement, verify and review to awaiting-human, with screenshots of each stage
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 64 verification plan

### Implementation plan

Three edits to the verify-factory skill, plus a live run.

1. `.claude/skills/verify-factory/scripts/seed-project.sh`: write a `CLAUDE.md` into the scratch repo and commit it on main together with the seed backlog and `factory.yml`.
   - The text lives in one place, either a heredoc or a `scratch-CLAUDE.md` template file next to the script. Do not hard-code it twice.
   - Content: this is a scratch repo with no running app. Tasks produce plain files (for example `slogan.txt`) in the repo root. Verify should check each acceptance criterion by running `cat`, `ls` and `git diff main...HEAD` in the worktree and attach the command transcript as evidence. There are no tests, so the test command is not applicable.
   - It must also say there is no working-agreement set beyond this file. Start from `~/.factory/runs/48/evidence/live-review/scratch-CLAUDE.md`, which the earlier agent used to get past the block; reuse its wording where it fits.
   - Update the usage text in the script's `--help`.
   - The `blocked` seed path appends to `factory.yml` and commits. That is unaffected, but re-check it.
   - Do not add `verify.app` to `factory.yml`. The schema requires a `url`, and the scratch repo has no app to point it at.

2. `.claude/skills/verify-factory/SKILL.md`:
   - Launch, step 3: mention that the seeded project carries a `CLAUDE.md` with verify guidance.
   - New short section "Plan approval", placed before "Agent runs and cost". Every scratch run first parks at `awaiting-plan` and waits for the operator.
     - CLI: `. /tmp/verify-factory/current.env; FACTORY_HOME=$FACTORY_HOME node packages/daemon/dist/cli.js approve <run-id>`. On an awaiting-plan run it approves the plan and returns at once.
     - Web app: open the task page, then use the plan review controls: Approve plan, then Confirm approve plan (the control has a confirm step, plus Send back and Abort).
     - API: `POST /api/runs/<id>/approve-plan`.
     - After approval the run goes implement, verify, review, awaiting-human. The merge is approved with a second `factory approve`.
   - Fix the "Agent runs and cost" text that implies runs proceed on their own.
   - Add a pointer to the new journey and to the features file.

3. A way to drive the full path, with a screenshot per stage. Read `drive.py` first.
   - Add a `plan-to-review` journey. It waits for the run to reach awaiting-plan and snaps the task page, clicks Approve plan and Confirm approve plan in the browser, then snaps at implement, verify and awaiting-human.
   - It also asserts the verify step does not block. If `drive.py` already supports stage-wise polling, reuse it. Register the journey in `JOURNEYS`, and make `seed-agent-task.sh` accept a cheap `plain` kind (for example 'Write hello.txt with the word hello'), since the `question` task stops to ask the operator.
   - Add `features/plan-approval.md` and link it from `features/README.md`. Cover sub-features, how a user reaches them, and gotchas such as the turn cap tracked in TASK-66.
   - TASK-92 (`drive.py api` POST) is a separate task. Do not depend on it; approve via the browser and the CLI.

4. Run the journey live (see the verification plan) and save the screenshots to the task evidence folder.

5. Memory docs:
   - Review `_memory/basicTruths/systemArchitecture.md` and `repoStructure.md`. Update `repoStructure.md` if a new file is added under `.claude/skills/verify-factory/`; otherwise record that no update is needed.
   - In `_memory/knowledgeBase/designs/factory-design.md`, near the decision-3 paragraph (around line 735), add a note that the scratch project seeds its own verify guidance. This is probably the only edit there; if nothing in the design changes, say so in the task notes.

### Verification plan

### Acceptance criterion 1 (SKILL.md says runs wait for approval, with CLI and web steps)
- Read the new SKILL.md section and compare it with the real commands.
- Run `factory approve <run-id>` on a scratch awaiting-plan run and keep the CLI transcript.
- Click through the web approval with the skill's Playwright driver (verify-factory skill, `drive.py`) and keep the screenshots. Check the button labels in the section match `packages/web/src/components/PlanReview.tsx`.
- Edge cases: `factory approve` on a run that is not awaiting-plan must give a one-line error; the web "Plan to approve" chip appears on the board card and in the Needs you strip.

### Acceptance criterion 2 (seeded project carries verify guidance)
- Run `seed-project.sh` into a temp dir (no daemon needed) and check `git -C <dir> show main:CLAUDE.md` exists and `git status` is clean.
- Run `launch.sh` and then the `blocked` seed (`seed-agent-task.sh blocked`, free), to confirm the extra commit still works with the new file.
- The decisive check is the live run below. A seeded task must pass verify with no manual edits and no Retry.
- Edge cases: the CLAUDE.md text exists once, not duplicated.

### Acceptance criterion 3 (one seeded agent task goes Up Next to awaiting-human, with screenshots)
- Run `launch.sh`, then `seed-agent-task.sh plain`, then `drive.py journey plan-to-review`. Skill: verify-factory.
- Save one screenshot per stage: Up Next / awaiting-plan, after plan approval, implement, verify, review, awaiting-human (run state `awaiting-human`, "Ready for review" chip). Each shot is cropped with `--focus` and has a `-full.png` companion.
- Also save the API output for `/api/runs/<id>` and `sqlite3 -readonly state.db "select id, state from runs; select step, state from steps"`. The `steps` table should show verify as finished and not blocked.
- Expected cost: one Haiku run, at most $0.50 (the scratch cap). That is well under the $2 allowance, and the run is not conditional on anything.
- Do not approve the merge, so the run stays in awaiting-human. Run `cleanup.sh` afterwards and confirm the user's factoryd on 4747 is unchanged.
- Risks: Haiku hitting the turn cap (TASK-66); report it as a missing precondition and do not weaken the journey. If it happens, a retry is allowed once.

### Definition of done 1 (basicTruths review)
- Check `git diff --stat` for new files under `.claude/skills/verify-factory/`, and confirm `repoStructure.md` is updated or the task notes say why not. Same for `systemArchitecture.md`.

### Definition of done 2 (design reconciliation)
- Check the design doc for the scratch seed note, or a stated reason in the task notes for no change.

### Definition of done 3 (tests)
- If any TypeScript changed, run the narrowest package tests first. Skill-only changes touch no TypeScript tests.
- If there is a test for the seed script (grep `seed-project`), run it.
- Run `pnpm -r test` once at the end and paste the summary line in the task notes.

### Nearby features to re-check
- `drive.py journey board`, `task-page` and `runs` on a fresh launch, to prove the seed change did not disturb the existing journeys.
- `seed-agent-task.sh question` and `blocked` still behave as documented (the `question` run now also needs plan approval; update agent-question-reply.md if it does).
- `doctor.sh` passes.

<!-- factory:end run 64 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 37b63b63-abe5-4682-a256-e4db1a786315:
Changed: verify-factory skill: seed-project.sh now commits a CLAUDE.md (single template scripts/scratch-CLAUDE.md) giving verify its guidance. seed-agent-task.sh gained a `plain` kind (Write hello.txt, two ACs, no question). drive.py gained a `plan-to-review` journey (approve in browser, shot per stage, fails on blocked/aborted). SKILL.md has a new Plan approval section (CLI, web labels, API) plus fixes to the cost text and the journey/helper lists; new features/plan-approval.md linked from the README; agent-question-reply.md notes plan approval first. repoStructure.md updated; factory-design.md got a one-sentence note near decision-3. Committed on the branch.
Verified: Seeded a temp project with no daemon: CLAUDE.md is in main, status clean, one copy. Launch (scratch base /tmp/vf-task91, since another session's scratch instance was already on the default state file), doctor all PASS, journeys board/task-page/runs/blocked-run passed after the seed change. Live `plan-to-review` on a `plain` task passed: awaiting-plan, Plan to approve chip, Approve plan then Confirm approve plan in the browser, shots at implement, verify, review, awaiting-human, Ready for review chip. state.db: run awaiting-human, all steps done including verify (not blocked), cost about $0.22. CLI: `factory approve 2` on an awaiting-plan run approved it and returned; a second approve gave a one-line error. Cleanup done; user's factoryd on 4747 still pid 25719. pnpm -r test: core 845 passed (3 skipped), daemon 267 passed, web 312 passed. Not run: `agent-question` journey after the change (only doc updated), and I did not check the web Needs-you/board chip for the CLI-approved run separately. The first screenshot pass was redone because the stage crops showed only the header; the saved set is from the second run. The API output file for /api/runs/1 was not kept after the evidence folder was cleared of an earlier attempt; the run JSON is plan-to-review-run.json.
Left: Nothing required. Operator may want to run `seed-agent-task.sh question` + `drive.py journey agent-question` once, since that run now needs plan approval first and the journey does not yet approve it (documented in agent-question-reply.md, not automated).
Evidence: /Users/josh/.factory/runs/64/evidence/plan-to-review-01-awaiting-plan-board.png (and -full): Plan to approve chip in Needs you strip
/Users/josh/.factory/runs/64/evidence/plan-to-review-02-awaiting-plan-task.png: task page with Plan actions
/Users/josh/.factory/runs/64/evidence/plan-to-review-03-plan-confirm.png: Confirm approve plan step
/Users/josh/.factory/runs/64/evidence/plan-to-review-04-plan-approved.png: after approval
/Users/josh/.factory/runs/64/evidence/plan-to-review-05-stage-implement.png: Run section at implement
/Users/josh/.factory/runs/64/evidence/plan-to-review-06-stage-verify.png: Run section at verify
/Users/josh/.factory/runs/64/evidence/plan-to-review-07-stage-review.png: Run section at review
/Users/josh/.factory/runs/64/evidence/plan-to-review-08-stage-awaiting-human.png: Run section at awaiting-human
/Users/josh/.factory/runs/64/evidence/plan-to-review-09-ready-for-review-board.png: Ready for review chip
/Users/josh/.factory/runs/64/evidence/plan-to-review.log and plan-to-review.out: journey log, all PASS
/Users/josh/.factory/runs/64/evidence/plan-to-review-run.json and GET-api-runs-1.api.json: API output for the run
/Users/josh/.factory/runs/64/evidence/state-db.txt: runs and steps tables (verify done)
/Users/josh/.factory/runs/64/evidence/cli-approve-plan.txt: factory approve on awaiting-plan, then one-line error
/Users/josh/.factory/runs/64/evidence/cli-approve-unknown-run.txt: approve on an unknown run
/Users/josh/.factory/runs/64/evidence/user-factoryd-pid-after.txt: user's factoryd pid 25719 after cleanup
/Users/josh/.factory/runs/64/evidence/regression/: board, task-page, runs, blocked-run journey output after the seed change
/Users/josh/.factory/runs/64/evidence/pnpm-test.log: full pnpm -r test output

Review of run 64 by opus: nothing blocks merging
The SKILL.md plan-approval section, the seeded scratch CLAUDE.md and the plan-to-review journey match the real labels, CLI messages and states, and criteria 1 and 2 are met. Criterion 3 is mostly met: the journey never photographs the task in Up Next, never checks that verify and review ran, and can pick the wrong awaiting-plan run. The agent-question journeys now need a manual plan approval first. None of this blocks the merge; it suits a follow-up.

Evidence for run 64: 10 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-91?run=64
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T18:33:35Z

---

executor: factory
run: 61
blocked: plan
reason: the plan session did not return a valid plan ([
  {
    "code": "custom",
    "path": [
      "context",
      13,
      "path"
    ],
    "message": "must be a path relative to the worktree that stays inside it"
  }
])

---

author: factory
created: 2026-12-10T18:33:49Z

---

executor: factory
run: 61
aborted by: web
retry: run 2 queued

---

author: factory
created: 2026-12-10T18:34:45Z

---

executor: factory
run: 62
blocked: plan
reason: the plan session did not return a valid plan ([
  {
    "code": "custom",
    "path": [
      "context",
      13,
      "path"
    ],
    "message": "must be a path relative to the worktree that stays inside it"
  }
])

---

author: factory
created: 2026-12-11T03:00:36Z

---

executor: factory
run: 62
aborted by: web
retry: run 3 queued

---

author: factory
created: 2026-12-11T03:01:22Z

---

executor: factory
run: 64
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:02:13Z

---

executor: factory
run: 64
plan: approved by web

---

author: factory
created: 2026-12-11T03:02:15Z

---

executor: factory 5eb57de-dirty
run: 64
starting: implement

---

author: factory
created: 2026-12-11T03:35:09Z

---

executor: factory
run: 64
merged: fc3633dc58751b4555994cc62e87d6c832b48480
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 64 (branch factory/TASK-91-r3) into main as commit fc3633dc58751b4555994cc62e87d6c832b48480.

Changed: verify-factory skill: seed-project.sh now commits a CLAUDE.md (single template scripts/scratch-CLAUDE.md) giving verify its guidance. seed-agent-task.sh gained a `plain` kind (Write hello.txt, two ACs, no question). drive.py gained a `plan-to-review` journey (approve in browser, shot per stage, fails on blocked/aborted). SKILL.md has a new Plan approval section (CLI, web labels, API) plus fixes to the cost text and the journey/helper lists; new features/plan-approval.md linked from the README; agent-question-reply.md notes plan approval first. repoStructure.md updated; factory-design.md got a one-sentence note near decision-3. Committed on the branch.
Verified: Seeded a temp project with no daemon: CLAUDE.md is in main, status clean, one copy. Launch (scratch base /tmp/vf-task91, since another session's scratch instance was already on the default state file), doctor all PASS, journeys board/task-page/runs/blocked-run passed after the seed change. Live `plan-to-review` on a `plain` task passed: awaiting-plan, Plan to approve chip, Approve plan then Confirm approve plan in the browser, shots at implement, verify, review, awaiting-human, Ready for review chip. state.db: run awaiting-human, all steps done including verify (not blocked), cost about $0.22. CLI: `factory approve 2` on an awaiting-plan run approved it and returned; a second approve gave a one-line error. Cleanup done; user's factoryd on 4747 still pid 25719. pnpm -r test: core 845 passed (3 skipped), daemon 267 passed, web 312 passed. Not run: `agent-question` journey after the change (only doc updated), and I did not check the web Needs-you/board chip for the CLI-approved run separately. The first screenshot pass was redone because the stage crops showed only the header; the saved set is from the second run. The API output file for /api/runs/1 was not kept after the evidence folder was cleared of an earlier attempt; the run JSON is plan-to-review-run.json.
Left: Nothing required. Operator may want to run `seed-agent-task.sh question` + `drive.py journey agent-question` once, since that run now needs plan approval first and the journey does not yet approve it (documented in agent-question-reply.md, not automated).

Review: nothing blocked merging. The SKILL.md plan-approval section, the seeded scratch CLAUDE.md and the plan-to-review journey match the real labels, CLI messages and states, and criteria 1 and 2 are met. Criterion 3 is mostly met: the journey never photographs the task in Up Next, never checks that verify and review ran, and can pick the wrong awaiting-plan run. The agent-question journeys now need a manual plan approval first. None of this blocks the merge; it suits a follow-up.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
