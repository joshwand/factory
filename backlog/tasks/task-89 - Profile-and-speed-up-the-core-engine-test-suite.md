---
id: TASK-89
title: Profile and speed up the core engine test suite
status: Pending Review
assignee:
  - '@claude'
created_date: '2026-12-09T21:53:29Z'
updated_date: '2026-12-23T06:39:00Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/engine.test.ts
ordinal: 89000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The full test command (`pnpm -r test`) takes about 5 to 6 minutes in factory runs, and factory runs it in verify and again at merge when the target branch has moved. It was about 75s for packages/core when this task was created on 2026-12-09.

Measured on 2026-12-22 from the merge log of TASK-139 run 1, on a busy machine (load average 21 to 24 on 12 cores): core 262s, daemon 66s, web 10s. src/engine/engine.test.ts alone took 256s of core's 262s, because Vitest runs the tests inside one file one at a time. Daemon's tests start only after core's finish, because pnpm orders packages by dependency. The 60 review step and fix loop tests started about 5,200 git processes, about 87 per test.

Scope approved by the user on 2026-12-22: split engine.test.ts into several files, and run daemon's tests at the same time as core's.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A per-test timing breakdown of engine.test.ts is recorded in the task notes, naming the slowest tests and where their time goes
- [ ] #2 The full packages/core suite runs in under half its current time (about 75s now), or the notes explain why that is not achievable and what the floor is
- [ ] #3 No test is removed or weakened to save time without the change being listed in the notes and approved
- [ ] #4 Daemon's tests start without waiting for core's tests to finish, in both the root test script and factory.yml's verify.tests
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Split packages/core/src/engine/engine.test.ts into about 6 to 8 files along its top-level describe blocks, balanced by measured time, with the shared fakes and setup in one helper module. Move code only; change no assertion. Do the move with a script, so it can be rerun if main changes the file before this merges.
2. Add --no-sort to the root test script and to verify.tests in factory.yml.
3. Merge order: open runs TASK-141, TASK-121.1 and TASK-122.13 (and feature/TASK-122) also add tests to engine.test.ts. Check them before merging and rerun the split script on current main.

Verification plan
- AC1 (timing breakdown): per-test and per-file timings from a Vitest JSON report, slowest tests listed in the notes, plus the git process count.
- AC2 (under half the time): full core suite timed before and after, back to back on the same machine, with the load average noted for each.
- AC3 (no test removed or weakened): sorted list of full test names before and after, diffed; it must be empty. Skipped count must match.
- AC4 (daemon does not wait): start times of the core and daemon suites in one full run's output.
- DoD: repoStructure.md updated for the new files; one full pnpm test run with its summary lines.
- Edge cases: shared mutable state between files, temporary folders and ports when core and daemon run together, timeouts under load (see TASK-95).
- Independent review of the diff by a different model before asking the user.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### How to review

Branch `task-89`, 3 commits, not merged: `de34d27` (split), `256c5b2` (`--no-sort`), `9817661` (`--no-bail` after the review). See the diff with `git diff main...task-89`; run it with `pnpm test` on that branch.

### What changed for you

The full test command takes about 1.5 minutes instead of 5.6. Factory uses the new command, from `factory.yml`, in verify and at merge.

### Significant changes

- `engine.test.ts` is replaced by 8 files, `engine-*.test.ts`, with shared fakes and setup in `engine-test-fixtures.ts`, which the package build excludes.
- `pnpm test` and `verify.tests` are now `pnpm -r --no-sort --no-bail test`. Daemon's tests start with core's, and a failure in one package no longer stops the others.

### Evidence per criterion

All timings are from a shared, busy machine (12 cores). Load is the one-minute average before and after each run.

| Item | Result | Evidence |
|---|---|---|
| AC1 timing breakdown | shown | Slowest tests and per-file times: [before](../../_memory/knowledgeBase/evidence/TASK-89/before-analysis.txt), [after](../../_memory/knowledgeBase/evidence/TASK-89/after-analysis.txt). The slowest test took 2.9s of 279s, so no single test dominates. Tests create a real git repo and run the engine on it: 60 review and fix loop tests started about 5,200 git processes. |
| AC2 core in under half the time | shown against today's time, not against the original 75s | In full runs core went from 279s to 98s, and alone from 282s to 73s. The criterion's "about 75s now" dates from 2026-12-09; half of that is not met. Git work per test is unchanged and sets the floor. |
| AC3 no test removed or weakened | shown | [Name comparison](../../_memory/knowledgeBase/evidence/TASK-89/names-compare.txt): identical, 1480 passed and 4 skipped both times. The reviewer separately matched every test body to main. |
| AC4 daemon does not wait | shown | Core and daemon both start at 22:19:12 in the [final run](../../_memory/knowledgeBase/evidence/TASK-89/full-suite-after.txt); [before](../../_memory/knowledgeBase/evidence/TASK-89/full-suite-before.txt), daemon started 4m40s after core. |
| DoD1 basicTruths | shown | `repoStructure.md` updated. The agents found no stale mention in `systemArchitecture.md`. |
| DoD2 factory-design.md | no update needed | Its only mention of the test command describes a past run. |
| DoD3 full run passes | shown | 337s before (load 17.8 to 9.8), 100s on the final commit's code and config (load 7.3 to 33.9): web 453 passed, core 1480 passed and 4 skipped, daemon 345 passed. |

### Deviations, judgment calls and open questions

1. Merge order: these branches also add tests to `engine.test.ts`: TASK-141 run 1, TASK-121.1 run 2, TASK-122.13 run 1, TASK-122.12 run 1 and `feature/TASK-122`. The later merge gets a modify/delete conflict, and keeping the deletion would drop its new tests. The [split script](../../_memory/knowledgeBase/evidence/TASK-89/split-engine-tests.mjs) can be rerun on a newer main.
2. The daemon test "re-syncs when config.yml changes" failed once in 3 full runs after the split (`ENOTEMPTY` while deleting its temporary folder). It also failed in earlier factory runs, including TASK-143 run 1. The extra load may make it fail more often. Not fixed here.
3. Not verified: a real factory verify or merge step with the new command.
4. The default Definition of Done in `backlog/config.yml` still says `pnpm -r test`, which runs packages in the old order. Not changed.

### Independent review

Sonnet built it and Opus reviewed it. The review found no lost or altered test.

- A failing package stopped the others and hid their failures: fixed with `--no-bail`. The reviewer confirmed the behavior in a small throwaway workspace; it was not reproduced with the real suites.
- Unmerged branches edit the deleted file: see item 1 (merge order).
- More load against unchanged time limits, and a slightly more exposed port race: no timeouts seen in the 3 full runs; not changed.
- Two stale mentions of the old command: the one in `packages/core/vitest.config.ts` is fixed; for the other see item 4 (default Definition of Done).

### Diff summary

- Tests: `engine.test.ts` removed, 8 test files and a fixtures module added in `packages/core/src/engine/`.
- Config: `package.json`, `factory.yml`, `packages/core/tsconfig.json`, and a comment in `packages/core/vitest.config.ts`.
- Docs: `_memory/basicTruths/repoStructure.md`.

### Git use in the engine tests

Counted by script on 2026-12-22, over 364 test definitions: 33 run git themselves, 36 use the worktree, repo or branch, and 295 do neither. Every test still gets a real repo, because the engine calls git directly. 295 is an upper limit for tests that could run on a fake git.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-23T06:35:53Z

---

The user decided on 2026-12-22: merge after TASK-141 and TASK-122.13 have merged, then rerun the split script on the latest main and repeat the test name comparison and the full run. TASK-122.13 targets feature/TASK-122, so its tests reach main only when that feature branch merges.

---

author: @claude
created: 2026-12-23T06:39:00Z

---

The user decided on 2026-12-22 (replaces the earlier merge order): merge after TASK-141 has merged into main, without waiting for TASK-122.13 or TASK-122. Before merging, rerun the split script on the latest main and repeat the test name comparison and the full run. When feature/TASK-122 later merges into main, its version of engine.test.ts needs the split script too, so its new tests are not dropped.

---
<!-- COMMENTS:END -->
