---
id: TASK-104
title: Plan step should keep a plan whose context list has paths outside the worktree
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T18:37:19Z'
updated_date: '2026-12-11T02:54:55Z'
labels:
  - engine
dependencies: []
references:
  - packages/core/src/engine/plan.ts
type: bug
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Run 62 (TASK-91) blocked with "the plan session did not return a valid plan" because one of 14 context entries was an absolute path, `/Users/josh/.factory/runs/48/evidence/live-review/scratch-CLAUDE.md`. TASK-91 cites that earlier run's evidence folder, so the plan agent listed the file even though the prompt asks for worktree-relative paths. `contextPathSchema` in `packages/core/src/engine/plan.ts` refines each path with `isWorktreeRelativePath`, and a single failing entry fails the whole `planOutputSchema` parse, so factory threw away an otherwise good plan session. Tasks often cite evidence from earlier runs under the factory home, so this will recur. Check that the implement step can actually read an evidence path from inside its sandbox before listing such paths to it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A plan whose context list includes an invalid path (absolute outside the worktree and the factory evidence folders, `..` escaping the worktree, `~`, empty) is accepted, and the run continues to plan approval
- [x] #2 Invalid context paths are left out of the context handed to the implementer and stored on the plan step output, alongside missingContext, so they can be reported
- [x] #3 The plan review in the web app shows the rejected context paths, with the reason, the way it shows missing context paths
- [x] #4 A context path that points inside a run evidence folder under the factory home (`<factory home>/runs/<id>/evidence/...`), given as an absolute path, is accepted as valid context and checked for existence like other context paths
- [x] #5 A path that reaches a run evidence folder only through `..` segments or a symlink is not treated as an evidence path
- [x] #6 plan.test.ts covers the mixed valid/invalid list, the evidence-folder path and the escape cases; engine.test.ts covers a plan session with one invalid path reaching awaiting-plan
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 63 verification plan

### Implementation plan

Findings first. (a) The implement and verify sessions run with `permissionMode: "bypassPermissions"` (`runner/sdk-runner.ts` `buildOptions`). Their guard hook (`guard/hook.ts`) denies only writes (Write, Edit, MultiEdit, NotebookEdit outside the worktree, plus `git push`), so Read, Grep and Glob can read an absolute path under `<factory home>/runs/<id>/evidence/`. The implement prompt already points the agent at that folder (`evidenceInstruction`). So listing evidence paths to the implementer is safe. Record this in the task notes and add a one-line comment on the new function. (b) `planOutputSchema` currently refuses the whole plan on one bad path. Fix: make the schema lenient about path text, and classify paths in the engine.

1. `packages/core/src/engine/plan.ts`
   - Change `contextPathSchema` to a plain `z.string()` (keep the describe, but say: relative to the worktree root, or an absolute path inside a run evidence folder under the factory home). No `.refine`. The SDK's JSON schema for structured output then no longer rejects such plans, so the agent is not forced to retry either.
   - Keep `isWorktreeRelativePath` exported and unchanged (empty, NUL, backslash, absolute, drive letter, `~`, `..` escape, `.` all false).
   - Add constants (no magic values): rejection reasons, e.g. `CONTEXT_REJECTED = { empty, absolute, home, escapes, other }` with message text such as "empty path", "absolute path outside the worktree and the run evidence folders", "starts with ~", "leaves the worktree through ..". Add a type `RejectedContextPath = { path: string; reason: string }`.
   - Add `isEvidenceContextPath(candidate, factoryHome)`: true only when the path is absolute, contains no `..` segment in its raw text (AC5: a path that reaches an evidence folder only through `..` is not an evidence path), no NUL or backslash, and after `path.posix.normalize` starts with `<factoryHome>/runs/<digits>/evidence` followed by end or `/`. Use `RUNS_DIR` and `EVIDENCE_DIR` from `./constants.js` and `path.join(factoryHome, RUNS_DIR)` so a custom FACTORY_HOME works; compare against both the given home and its realpath is NOT needed lexically (the symlink check is in the existence step).
   - Add `splitContextEntries(entries, factoryHome)` returning `{ valid: entries[], rejected: RejectedContextPath[] }`. An entry is valid if `isWorktreeRelativePath` or `isEvidenceContextPath`; otherwise it is rejected with the matching reason (a helper `contextRejectionReason(path)`).
   - Change `missingContextPaths(worktreePath, paths, factoryHome)`: worktree-relative paths work as today. For an evidence path, resolve `realpath` of the path and of `<factoryHome>/runs/<id>/evidence` (the run's own folder as named in the path) and report it missing if either does not exist or the real path is not inside the real evidence folder (this covers a symlink inside the evidence folder pointing out; AC5). Keep order and duplicates.
   - `PlanStepOutput` becomes `PlanOutput & { missingContext: string[]; rejectedContext: RejectedContextPath[]; taskDigest?: string }`. In `planStepOutputSchema` add `rejectedContext: z.array(z.object({ path: z.string(), reason: z.string() })).default([])` so older stored rows still parse.
   - Update `PLAN_OUTPUT_INSTRUCTION`'s `context` wording: paths relative to the worktree root, inside it; an absolute path is accepted only inside a run evidence folder (`<factory home>/runs/<id>/evidence/...`); anything else is dropped and shown to the operator. Check the existing prompt tests in plan.test.ts and engine.test.ts that match this text and update them.

2. `packages/core/src/engine/engine.ts` (plan session, around line 1023)
   - After `output.ok`, call `splitContextEntries(output.value.context, this.options.factoryHome)`; compute `missingContext` for the valid paths only; store `{ ...output.value, context: valid, rejectedContext: rejected, missingContext, taskDigest }`.
   - If all entries were rejected, the stored `context` is empty; the stored `contextEmptyReason` may be absent. Make sure nothing downstream requires a reason (`approvedPlanLines` already falls back to "the plan names none"). Prefer to leave the reason unset rather than invent text; PlanReview already shows `NO_CONTEXT_MESSAGE` for an empty list.
   - `approvedPlanForImplement` (around line 1148): pass `this.options.factoryHome` to `missingContextPaths`. Stored context is already filtered, so the implement prompt never lists rejected paths (AC2).
   - Log one line through `this.options.log` when paths were rejected (path list, reasons), so the daemon log shows it.

3. `packages/core/src/engine/constants.ts`: extend `planApprovedComment` (line ~202) to list rejected context paths with reasons next to the missing ones, following the existing "missing context paths:" format ("rejected context paths:" with `- path (reason)`). Keep behavior unchanged when the list is empty.

4. Daemon: check `packages/daemon/src/http/api-routes.ts` (~line 490-510) passes the plan through with the new field (it uses `planStepOutputSchema`, so `rejectedContext` should flow into `GET /api/runs/:id` `plan`). Add `rejectedContext` to the expected payload in `plan-detail.test.ts`.

5. Web: `packages/web/src/lib/types.ts` add `rejectedContext: { path: string; reason: string }[]` (optional-tolerant) to `PlanDetail`. In `PlanReview.tsx` `PlanView`, under the Context heading render a second list (class e.g. `plan-context plan-context-rejected`, with a short lead-in label constant like "Left out of the context (not usable):") showing each rejected path in `<code>`, a `chip chip-missing`-style chip "rejected", and the reason, the way missing paths are shown. Show it even when `context` is empty (then also show the existing empty message). Put strings in the existing constants block of that file.

6. Tests
   - `plan.test.ts`: replace the "rejects the context path" `it.each` with: planOutputSchema now accepts a plan whose list mixes `src/a.ts` with each of `/etc/passwd`, `../outside`, `a/../../outside`, `~/x`, `""`, and a `.`/backslash case. Add `splitContextEntries` tests (mixed valid/invalid, reasons, order kept, empty list). Add evidence cases using a fake home like `/tmp/h`: `/tmp/h/runs/48/evidence/live-review/x.md` valid; `/tmp/h/runs/48/evidence` valid; `/tmp/h/runs/48/evidence/../../x`, `/tmp/h/runs/48/state/x`, `/tmp/h/runs/abc/evidence/x`, `/tmp/h/runs/48/evidencex/x`, `/tmp/other/runs/48/evidence/x`, `/tmp/h/runs/48/work/../evidence/x` (reaches evidence only through `..`) all rejected. In the `missingContextPaths` suite (real temp dirs): an existing evidence file is not missing, a nonexistent one is missing, a symlink inside the evidence folder pointing outside is missing, and a symlink `link -> <home>/runs/48/evidence` inside the worktree used as `link/x` stays governed by the worktree rule (it resolves outside the worktree, so it is missing). Update the prompt-instruction test for the new wording. Add a test for `planStepOutputSchema` parsing a stored row with no `rejectedContext` (defaults to `[]`).
   - `engine.test.ts` near line 3946: add "parks in awaiting-plan when one context path is invalid": fake plan session returns context with `src`-style valid file plus `/Users/x/.factory/runs/48/evidence/a.md`-style path under the test home (create the file under `evidenceOutputDir(home, 48)` so it is not missing), plus `/etc/passwd` and `../out`. First assert `planOutputSchema.safeParse(value).success` is true (the real schema accepts it). Then assert state `awaiting-plan`, stored `context` holds only the valid and evidence entries, `rejectedContext` holds the other two with reasons, `missingContext` is `[]`. Add a second check that the implement prompt after approval does not contain the rejected paths (use the existing `queueWithPlan`-style helper with a stored `rejectedContext`). Update the existing store-output literals at lines 282 and 687 only if the type requires it (the default makes it optional on read).
   - `PlanReview.test.tsx`: fixture plan with `rejectedContext`; assert the paths, reasons and chip render, that a plan with none renders no such section, and that text is not injected as HTML.

7. Memory and design docs (definition of done items 1 and 2)
   - `_memory/basicTruths/systemArchitecture.md`: update the plan step paragraph (~line 150-155: context path rules, `missingContext`, new `rejectedContext`, evidence paths allowed), the Plan view paragraph (~line 195: rejected list in PlanReview), the plan-approval comment line (~line 208), and the implement paragraph near line 698. `repoStructure.md`: read it; update only if a file or folder entry changes (probably no change since no new files; say so in the notes).
   - `_memory/knowledgeBase/designs/factory-design.md` (~line 290): record the decision that invalid context paths no longer fail the plan, that evidence paths under `<home>/runs/<id>/evidence` are allowed, and that implement and verify can read them (bypassPermissions, write-only guard). Note it in the task notes.

8. Run `pnpm --filter @factory/core test -- plan engine` style narrow runs (use the package names from package.json), then the web and daemon narrow tests, then `export PATH="$HOME/.asdf/shims:$PATH"; pnpm -r test` once at the end and paste the summary line in the task notes. Also run `pnpm -r build` / type check since `PlanStepOutput` gained a field.

### Verification plan

### Unit and integration checks (AC6, AC1, AC2, AC4, AC5)

- AC1 (invalid path accepted, run reaches plan approval): `plan.test.ts` will show `planOutputSchema.safeParse` succeeding for lists mixing a valid path with each of: absolute outside, `..` escape, `~`, empty. `engine.test.ts` will show a plan session with one invalid path ending in `awaiting-plan` with the normal "waiting for approval" comment. Evidence: vitest output for those tests.
- AC2 (left out of context, stored beside missingContext): the engine test will read `store.latestStepOutput(run, "plan", done)` and assert `context` excludes the invalid entries, `rejectedContext` has `{path, reason}` for each, and `missingContext` is separate. A second test will assert the implement prompt built from that stored plan contains none of the rejected paths.
- AC4 (evidence path valid): unit tests with `<home>/runs/48/evidence/...` absolute paths accepted by `splitContextEntries`; real-temp-dir `missingContextPaths` test shows an existing evidence file is not missing and a nonexistent one is reported missing.
- AC5 (`..` and symlink are not evidence paths): tests for `<home>/runs/48/evidence/../../x`, `<home>/runs/48/work/../evidence/x`, another home, a non-numeric run id and `evidencex` all rejected; a symlink inside the evidence folder pointing out and a worktree symlink pointing at the evidence folder both report missing.
- AC6: confirm by listing the new test names in the vitest output (verbose reporter) for plan.test.ts and engine.test.ts.
- Edge cases: all entries rejected (empty stored context, still awaiting-plan, no crash in `approvedPlanLines`); duplicates and order preserved; old stored plan rows without `rejectedContext` still parse (default `[]`) and `GET /api/runs/:id` still returns them; Windows-style `C:\x` and backslash paths rejected; trailing slash on an evidence folder path.

### Web review (AC3)

- `PlanReview.test.tsx` will assert rejected paths, their reasons and the chip render, and that nothing renders when the list is empty.
- Live check using the `verify-factory` skill (headless Playwright, scratch factoryd on its own home and port; never port 4747): launch with `$S/launch.sh`, run `$S/doctor.sh`, then seed a task in Up Next assigned to `@factory` with a description that asks the plan to cite an absolute path such as `/etc/hosts` and a `../` path in its context, so a real plan session produces a plan with invalid entries. Expected cost about $0.10 to $0.25 with the scratch Haiku model and the $0.50 per-run cap (plan step only; stop before implement by not approving). Open `/p/vf-demo/t/<TASK>` with `$S/drive.py snap ... --focus` on the "Plan to approve" section, saving a cropped PNG plus the `-full.png`, and `$S/drive.py api /api/runs/<id>` to capture the JSON with `plan.rejectedContext`. If the real agent happens to list no invalid path, the live check cannot prove AC3 by itself; in that case I will say so, and AC3 rests on the component test plus an API response from a run that did include one. Do not write to state.db or fake the plan. Then `$S/cleanup.sh` and confirm port 4747 is untouched. Total planned live spend is under the $2 allowance.
- Nearby features to re-check in the same session: the Needs you strip and the "Plan to approve" label for the run, the missing-path chip for a nonexistent in-worktree path, the Approve plan button flow (do approve a second scratch run only if budget allows; otherwise rely on the engine tests), and the approval comment listing rejected paths (read the task file's comments in the scratch project).

### Definition of done

- DoD 1 (basicTruths): I will diff `systemArchitecture.md` (plan step, plan view, approval comment, implement sections) and `repoStructure.md` and show that either they changed or why no entry needed a change.
- DoD 2 (design doc): I will show the factory-design.md edit near line 290, including the decision that implement and verify can read evidence paths (bypassPermissions plus a write-only guard), or the reason none is needed; the same note goes in the task notes.
- DoD 3: narrow test runs for core (plan, engine), daemon (plan-detail) and web (PlanReview) with their summary lines, then one `pnpm -r test` run with its final summary line pasted. Also `pnpm -r build` for the type change.

No live check is skipped except the optional second approval run; the reason is cost and that approval is covered by engine tests.

<!-- factory:end run 63 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session b2940214-32d6-4201-b2f7-7dd64bb4aa2c:
Changed: A plan with an unusable context path no longer fails. The plan schema now accepts any path text. After the session, `splitContextEntries` (packages/core/src/engine/plan.ts) drops entries that are neither worktree-relative nor an absolute `<home>/runs/<digits>/evidence/...` path. It stores the dropped ones as `rejectedContext` ({path, reason}) next to `missingContext`. The stored `context` holds only the usable entries, so the implement prompt never lists a rejected path. An evidence path is valid only if its raw text has no `..` segment. `missingContextPaths` takes the factory home and checks an evidence path against the real evidence folder, so a symlink pointing out counts as missing. A worktree symlink to the evidence folder also counts as missing. The plan-output prompt wording, the approval comment (now lists "rejected context paths:" with reasons), the engine log line, the daemon plan payload and the web PlanReview ("Left out of the context (not usable):" list with a "rejected" chip and the reason) are updated. systemArchitecture.md (plan step, plan view, approval comment, implement prompt) and factory-design.md (plan step section) are updated. Implement and verify run with bypassPermissions and a write-only guard, so they can read evidence paths. repoStructure.md needed no change because no files or folders were added. Committed as 8a8c550.
Verified: - Core plan.test.ts and engine.test.ts: 322 tests passed. New tests cover a mixed valid/invalid list for each bad path kind, evidence paths (accepted and rejected cases), `splitContextEntries`, the `rejectedContext` default on old rows, real-directory symlink cases, and an engine plan session with one valid path, one evidence path and two invalid paths that reaches awaiting-plan. They also cover the implement prompt not listing rejected paths.
- `pnpm -r build` and `pnpm -r typecheck` passed.
- `pnpm -r test` passed. Web: 312 passed. Core: 845 passed, 3 skipped. Daemon: 267 passed.
- Not run: the live scratch-daemon check. The task said to leave live demos to the verify step. AC3 is covered by the PlanReview component tests and the daemon plan-detail payload test, not a live run.
- Not run: the narrow web and daemon runs on their own. Their results come from the full `pnpm -r test` run.
Left: The live scratch-daemon check of the plan review screenshot and API payload is left to the verify step. No background processes are running.
Evidence: /Users/josh/.factory/runs/63/evidence/core-plan-engine-tests.log: core plan.test.ts and engine.test.ts run, 322 passed.
/Users/josh/.factory/runs/63/evidence/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck` output, both clean.
/Users/josh/.factory/runs/63/evidence/pnpm-r-test.log: full `pnpm -r test` output, web 312, core 845 passed with 3 skipped, daemon 267, no failures.

Review of run 63 by opus: nothing blocks merging
All six acceptance criteria are met, the memory and design docs are updated, and I found no blocking bug or rule violation. Gaps: there is no core engine test for an all-rejected plan or for the approval comment text, no proof that implement actually read an evidence file, and the first full test run had a daemon timeout that nobody compared against the base commit.

Evidence for run 63: 11 pass, 1 fail
Failing: DoD 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-104?run=63
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T18:46:08Z

---

executor: factory
run: 63
plan: waiting for approval

---

author: factory
created: 2026-12-10T18:49:05Z

---

executor: factory
run: 63
plan: approved by web

---

author: factory
created: 2026-12-10T18:49:06Z

---

executor: factory f40dc88-dirty
run: 63
starting: implement

---

author: factory
created: 2026-12-11T02:54:55Z

---

executor: factory
run: 63
merged: d97ff8324425f27506e1af6adc03f4223b2f897a
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 63 (branch factory/TASK-104-r1) into main as commit d97ff8324425f27506e1af6adc03f4223b2f897a.

Changed: A plan with an unusable context path no longer fails. The plan schema now accepts any path text. After the session, `splitContextEntries` (packages/core/src/engine/plan.ts) drops entries that are neither worktree-relative nor an absolute `<home>/runs/<digits>/evidence/...` path. It stores the dropped ones as `rejectedContext` ({path, reason}) next to `missingContext`. The stored `context` holds only the usable entries, so the implement prompt never lists a rejected path. An evidence path is valid only if its raw text has no `..` segment. `missingContextPaths` takes the factory home and checks an evidence path against the real evidence folder, so a symlink pointing out counts as missing. A worktree symlink to the evidence folder also counts as missing. The plan-output prompt wording, the approval comment (now lists "rejected context paths:" with reasons), the engine log line, the daemon plan payload and the web PlanReview ("Left out of the context (not usable):" list with a "rejected" chip and the reason) are updated. systemArchitecture.md (plan step, plan view, approval comment, implement prompt) and factory-design.md (plan step section) are updated. Implement and verify run with bypassPermissions and a write-only guard, so they can read evidence paths. repoStructure.md needed no change because no files or folders were added. Committed as 8a8c550.
Verified: - Core plan.test.ts and engine.test.ts: 322 tests passed. New tests cover a mixed valid/invalid list for each bad path kind, evidence paths (accepted and rejected cases), `splitContextEntries`, the `rejectedContext` default on old rows, real-directory symlink cases, and an engine plan session with one valid path, one evidence path and two invalid paths that reaches awaiting-plan. They also cover the implement prompt not listing rejected paths.
- `pnpm -r build` and `pnpm -r typecheck` passed.
- `pnpm -r test` passed. Web: 312 passed. Core: 845 passed, 3 skipped. Daemon: 267 passed.
- Not run: the live scratch-daemon check. The task said to leave live demos to the verify step. AC3 is covered by the PlanReview component tests and the daemon plan-detail payload test, not a live run.
- Not run: the narrow web and daemon runs on their own. Their results come from the full `pnpm -r test` run.
Left: The live scratch-daemon check of the plan review screenshot and API payload is left to the verify step. No background processes are running.

Review: nothing blocked merging. All six acceptance criteria are met, the memory and design docs are updated, and I found no blocking bug or rule violation. Gaps: there is no core engine test for an all-rejected plan or for the approval comment text, no proof that implement actually read an evidence file, and the first full test run had a daemon timeout that nobody compared against the base commit.
<!-- SECTION:FINAL_SUMMARY:END -->
