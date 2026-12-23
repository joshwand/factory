---
id: TASK-98
title: Factory should have public-quality user documentation
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T05:10:00Z'
updated_date: '2026-12-23T02:40:27Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Factory has no README and no docs/ folder. Its only documentation is agent-facing (_memory/, the verify-factory skill), so nobody else can install or use it, and the operator has no reference for config, CLI or the review flow. Audience: someone installing factory on their own machine, so the docs cannot assume this machine (asdf, ~/Dropbox paths, port 4747 habits). Decisions (user, 2026-12-11): reference pages are written by hand, not generated; screenshots come from real run fixtures loaded into a scratch store, not live agent runs; docs are kept current by a skill, with a GitHub pre-release workflow to follow later in a separate task. Subtasks run through factory on feature/TASK-98.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 README.md and a docs/ folder exist at the repo root and every docs page is reachable from the README
- [ ] #2 Every subtask is Done and merged into feature/TASK-98
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fix round 2 (merge conflict), session 442bd4a7-d33b-441e-8374-edee596d28d9:
Changed: Resolved both merge conflicts and committed the merge (b885a9e). In packages/core/vitest.config.ts I kept the 60s test timeout from main in our file layout. In packages/daemon/src/engine-host.test.ts the branches had each added a helper that retries a by-hand task status edit. I kept ours, which checks the exported LOCK_COLLISION_MESSAGE constant, and removed main's duplicate helper and its call.
Verified: I ran `pnpm install --offline` first to refresh dependencies after the merge. Then `pnpm -r build && pnpm -r typecheck && pnpm -r test` exited 0. The same typecheck failed before the install and rebuild: Ajv in core, and a stale core build in the daemon.
Left: 
Evidence: build-typecheck-tests.log: exit 0 for build, typecheck and tests across all packages after the merge.
typecheck-and-tests.log: the earlier failing typecheck, from before the dependency install and rebuild. Superseded by the log above.
Verdicts:
- s1: addressed, Both conflicted files resolved with no markers left, merge committed, and build, typecheck and tests pass.

Review of run 115 by opus: blocks merging
Both acceptance criteria pass in wording. Every docs page is linked from the README and all eight subtasks are Done. However, docs/cli.md, docs/web-app.md, docs/workflow.md and the README leave out the resolve-conflicts command and the "Resolve merge conflicts" web action that the target-branch merge brought in, and the update-docs skill's file map misses them too. Verify did not compare the pages with the code, so it did not catch this.

Fix round 3 (review), session 442bd4a7-d33b-441e-8374-edee596d28d9:
Changed: Documented the resolve-conflicts feature everywhere the review named, and fixed other drift I found while checking labels against the code.
- docs/cli.md: new `## resolve-conflicts` section with usage, the lone `-` for stdin, outputs and failure cases. It also gets a Source-line entry, an exit-code mention, and a place in the needs-a-running-factoryd table.
- README.md: added a command table row.
- docs/workflow.md: the merge-refusal text now covers Resolve merge conflicts, the CLI command and the route, and notes that conflict rounds don't count against `review.maxFixRounds`. The command summary table has a new row.
- docs/web-app.md: described the Resolve merge conflicts action (on the task page and the board card) with its guidance box, Start conflict fix button and messages. Added `ResolveConflictsAction` to the Source list.
- update-docs skill: added `resolve-conflicts.ts` to the CLI row, the `resolve-conflicts` route to the HTTP row, and `ResolveConflictsAction` to the web row.
- Drift found while comparing labels with the components and fixed: the plan approval button is "Approve specification" (with "Confirm approve specification"), not "Approve plan". The plan page heading is "Spec Review". The README's "Plan to approve" is now "Plan ready for you". Fixes are in web-app.md, workflow.md and the README.
Verified: - Every command in the cli.ts usage text now has a matching `## ` heading in docs/cli.md (checked with a loop).
- I grepped the `*_LABEL` strings in the web components against docs/web-app.md. The Resolve merge conflicts labels are covered. A few sub-field and status labels are still not named, such as Test log and the Turns and Minutes fields. The Resume fields are described in prose.
- `pnpm -r test` exited 0. The saved log also includes the heading check output.
- I did not re-run the screenshot script, and I did not do a full prose-versus-code comparison of every page. I checked commands and button labels only.
Left: Not done: the fixture logs still contain the owner name from `ls -la` output (s18, the operator's call). A few web labels (Test log, Turns, Minutes and similar) are not named in web-app.md.
Evidence: tests-and-cli-headings.log: exit 0 for `pnpm -r test` across all packages, plus the check that every usage-text command has a heading in docs/cli.md.
Verdicts:
- s16: addressed, Added resolve-conflicts to docs/cli.md (section, Source line, exit codes, needs-factoryd table), the README table, docs/workflow.md and docs/web-app.md, and the update-docs skill rows. Also compared the usage-text commands with the cli.md headings and the web label strings with web-app.md, and fixed the Approve specification and Spec Review label drift.

Review of run 115 by opus: nothing blocks merging
The round-2 problem with the missing resolve-conflicts docs (s16) is fixed: the CLI reference, README, workflow guide, web app guide and update-docs skill now cover the command, and their text matches resolve-conflicts.ts and the web labels. I found no new problems. The local username in the recorded fixture logs (s18) is still open for the operator to accept or reject.

Evidence for run 115: 3 pass, 1 fail
Failing: check 2
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98?run=115
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-22T22:02:05Z

---

executor: factory 5479c7c-dirty
run: 115
starting: implement

---

author: factory
created: 2026-12-23T02:40:23Z

---

executor: factory
run: 115
merged: 211dd2d648788097990243514a96ae91c9b589e3
branch: main
merge-time tests: passed
feature branch feature/TASK-98 deleted

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 115 (branch factory/TASK-98-r1) into main as commit 211dd2d648788097990243514a96ae91c9b589e3.

Subtasks:
- TASK-98.1: README should explain factory and get a new user to a first run
- TASK-98.2: docs should have a workflow and concepts guide
- TASK-98.3: docs should have a hand-written configuration reference
- TASK-98.4: docs should have a hand-written CLI reference
- TASK-98.5: Screenshot script should regenerate every docs image from real run fixtures
- TASK-98.6: docs should have a web app guide with screenshots
- TASK-98.7: docs should have a troubleshooting page
- TASK-98.8: update-docs skill should tell an agent which docs a change affects and how to update them

Feature branch feature/TASK-98: deleted.

Round 2:
Changed: Resolved both merge conflicts and committed the merge (b885a9e). In packages/core/vitest.config.ts I kept the 60s test timeout from main in our file layout. In packages/daemon/src/engine-host.test.ts the branches had each added a helper that retries a by-hand task status edit. I kept ours, which checks the exported LOCK_COLLISION_MESSAGE constant, and removed main's duplicate helper and its call.
Verified: I ran `pnpm install --offline` first to refresh dependencies after the merge. Then `pnpm -r build && pnpm -r typecheck && pnpm -r test` exited 0. The same typecheck failed before the install and rebuild: Ajv in core, and a stale core build in the daemon.

Round 3:
Changed: Documented the resolve-conflicts feature everywhere the review named, and fixed other drift I found while checking labels against the code.
- docs/cli.md: new `## resolve-conflicts` section with usage, the lone `-` for stdin, outputs and failure cases. It also gets a Source-line entry, an exit-code mention, and a place in the needs-a-running-factoryd table.
- README.md: added a command table row.
- docs/workflow.md: the merge-refusal text now covers Resolve merge conflicts, the CLI command and the route, and notes that conflict rounds don't count against `review.maxFixRounds`. The command summary table has a new row.
- docs/web-app.md: described the Resolve merge conflicts action (on the task page and the board card) with its guidance box, Start conflict fix button and messages. Added `ResolveConflictsAction` to the Source list.
- update-docs skill: added `resolve-conflicts.ts` to the CLI row, the `resolve-conflicts` route to the HTTP row, and `ResolveConflictsAction` to the web row.
- Drift found while comparing labels with the components and fixed: the plan approval button is "Approve specification" (with "Confirm approve specification"), not "Approve plan". The plan page heading is "Spec Review". The README's "Plan to approve" is now "Plan ready for you". Fixes are in web-app.md, workflow.md and the README.
Verified: - Every command in the cli.ts usage text now has a matching `## ` heading in docs/cli.md (checked with a loop).
- I grepped the `*_LABEL` strings in the web components against docs/web-app.md. The Resolve merge conflicts labels are covered. A few sub-field and status labels are still not named, such as Test log and the Turns and Minutes fields. The Resume fields are described in prose.
- `pnpm -r test` exited 0. The saved log also includes the heading check output.
- I did not re-run the screenshot script, and I did not do a full prose-versus-code comparison of every page. I checked commands and button labels only.
Left: Not done: the fixture logs still contain the owner name from `ls -la` output (s18, the operator's call). A few web labels (Test log, Turns, Minutes and similar) are not named in web-app.md.

Review: nothing blocked merging. The round-2 problem with the missing resolve-conflicts docs (s16) is fixed: the CLI reference, README, workflow guide, web app guide and update-docs skill now cover the command, and their text matches resolve-conflicts.ts and the web labels. I found no new problems. The local username in the recorded fixture logs (s18) is still open for the operator to accept or reject.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
