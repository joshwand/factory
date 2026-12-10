---
id: TASK-82.5
title: >-
  Evidence step should assemble the new page: merge, scorecard and
  check-after-merge list
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:06Z'
updated_date: '2026-12-10T18:16:07Z'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.2
  - TASK-82.3
  - TASK-82.4
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
  - packages/core/src/engine/evidence.ts
parent_task_id: TASK-82
ordinal: 81000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The evidence step must merge verify and review output without attributing it, de-duplicate, place each item in its most serious group, compute the scorecard, and write evidence.md in the new order (_memory/knowledgeBase/designs/evidence-presentation.md, Page order, Severity, Scorecard, Problems, Check after merge).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 evidence.md follows the page order in _memory/knowledgeBase/designs/evidence-presentation.md, leaving out empty problem groups and the Problems heading when there are none
- [x] #2 Each scorecard cell takes the worst severity of its items, names the worst item, and adds a count when several share it
- [x] #3 Requirements that can only be checked after merge appear as yellow unobserved problems and in the Check after merge list
- [x] #4 Disagreements between verify and review appear in the affected item's comments
- [x] #5 Rendering run 37's stored data, or a fixture built from it, produces a page equivalent to spikes/evidence-format/run-37-mockup.md
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 52 verification plan

### Implementation plan

Background: `renderEvidenceMarkdown` in `packages/core/src/engine/evidence.ts` still emits the old page (Factory facts, Verify write-up, Results table and so on). Verify's report (`verify-report.ts`) already carries status, method, proof, decisions and walkthrough. Review's report (`review.ts`) already carries structured `problems` and `decisions`. Review runs before the evidence step, and `engine.ts` `runEvidence` already reads it through `roundReview`. So the work is pure assembly inside core. It adds no new agent step and no schema change. The web app's rendering is TASK-82.6, and Approve making follow-up tasks is TASK-82.7. Both are out of scope.

1. New module `packages/core/src/engine/evidence-page.ts` (pure functions, no I/O), with its constants in `constants.ts` (NoMagicValues):
   - Severity helpers: an ordering red > yellow > green, and a `worse(a, b)` function. Reuse `DECISION_DOT` and `DECISION_SEVERITIES`.
   - A `PageProblem` model: `{severity, group, title, requirements[], expected, actual, comments[], proposedFix, scorecardCell, afterMerge?}`. Its source is not kept, so the page never attributes anything.
   - `buildProblems(report, review, checkedResults, baseComparison)` collects problems from two places.
     - Review problems pass through as they are.
     - Verify-derived problems are made from report entries and from facts factory has already judged (the `NewEvidenceResult` notes):
       - status `fail` or `not met` is 🔴 or 🟡 under Wrong or missing;
       - `not reported` is 🟡 under Unobserved or weakly checked;
       - a pass whose proof was dropped (`NO_PROOF_NOTE`, `EMPTY_LOG_NOTE`) is 🟡 under Unobserved or weakly checked;
       - `qualified pass` with "not observed" and walkthrough steps with `notObserved` are Unobserved or weakly checked, 🔴 when they cover the main flow and 🟡 otherwise, as the mockup shows;
       - base-comparison entries with status `new` or `not checked` are 🟡 under Unobserved or weakly checked;
       - method weaker than the approved plan names is 🟡 (Coverage rules).
   - De-duplicate: key a verify-derived problem by requirement id (for example "AC 5"). If a review problem names the same requirement, merge the two into one. Keep the more serious severity and group (`PROBLEM_GROUPS` order) and join the text. An item that fits several groups goes only to the most serious one (design, Scorecard).
   - Disagreement (AC4): when the verify status for a requirement is a pass and a review problem touches it, or when review `comments` or the evidence contradict verify, add a Comments line to that item, for example "Verify reported pass for AC 5; review found this bug." Never name which agent said it first beyond the disagreement itself. Review's own comments pass through unchanged.
   - Check after merge (AC3): a requirement that can only be checked after merge becomes a 🟡 Unobserved or weakly checked problem and a line in the Check after merge list. Decide the detection mechanism before coding (see the question below). The least invasive route is an optional `checkAfterMerge` text field (what to check, and when or where) on the verify report entries and on review problems. The evidence step reads it, raises the 🟡 problem and adds the list line. Adding this optional field needs a small prompt line and schema field in `verify-report.ts` and `review.ts`; the stored reports stay parseable because the field is optional.
   - `computeScorecard(problems, decisions)` returns five cells. A cell takes the worst severity of its items, names the worst item (short title) and adds `, +N more` when several share that severity. A clean cell reads "all criteria pass" or similar. Cell mapping: Correctness is bugs. Completeness is the Incomplete group and unmet or incomplete ACs and description items. Verification is Unobserved or weakly checked. Compliance is DoD items and CLAUDE.md or AGENTS.md rules. The cell is chosen by each problem's `scorecardCell`, which is set from group, requirement kind (`dod` goes to Compliance) and the review's text. If review does not say which cell, derive it from group plus requirement kind: Wrong or missing is Correctness, Incomplete is Completeness, Unobserved or weakly checked is Verification, and any `dod` or "no requirement / standing rule" item goes to Compliance. Agent decisions cell is a count by severity such as `🟡 2 · 🟢 5`. Decisions come from both reports. De-duplicate them by normalized text.
2. `renderEvidenceMarkdown` rewritten in `evidence.ts` to follow the page order in `evidence-presentation.md`:
   1. Header: `# <id>: <title>`, then `Run N · project · branch · commits · files, +a / -d`. This needs `runId`, `projectSlug` and diff stats added to `EvidenceMarkdownInput`. `engine.ts` must pass them; diff stats can be parsed from the captured `git diff --stat` output (`captureFactoryFiles` already writes it) or from a `git diff --shortstat` call.
   2. Scorecard table (one row, five cells).
   3. `## Problems`, with the line "Proposed fixes have not been made. Adopt them in a send-back, or leave them." Then `### Wrong or missing`, `### Incomplete`, `### Unobserved or weakly checked`. Each group is left out when empty, and the whole heading is left out when there are no problems (AC1). Each problem is the block from the design: dot, bold sentence, middle dot, requirements, then Expected (left out when empty), Actual, Comments (only when present), Proposed fix.
   4. `## Check after merge` (only when non-empty).
   5. `## Decisions the agent made` using the existing format, plus "Not asked for." when there is no requirement.
   6. `## Walkthrough`, reusing `walkthroughLines`.
   7. `## Coverage`: one row per requirement (Requirement, Status as dot plus word, Method, Proof quoted, Review). Edge cases from the plan share one row.
   8. One `<details>` block holding the verify write-up, test rerun and base comparison sections, the review markdown, the step durations and cost table, the captured files, the full file list and Earlier rounds. Keep escaping through `cell` and `linkTarget`.
   The `results` table stays as stored data (`replaceEvidenceResults` is unchanged, so `evidence-results.test.ts` and the daemon routes are unaffected). Only the markdown changes.
3. `engine.ts` `runEvidence` and `writeBundleEvidence`: pass the full review report (`roundReview`, not only `markdown`) and the new header fields into `renderEvidenceMarkdown`. `ReviewStanding` gains `problems` and `decisions` (or the whole report). `formatEvidenceNotes` is unchanged.
4. Tests, in the order written:
   - `evidence-page.test.ts`: severity ordering, de-duplication, cell worst-item and "+N more", disagreement comment, check-after-merge raising a yellow problem and a list line, empty groups and no Problems heading on a clean run.
   - `evidence.test.ts`: update the old render assertions to the new order.
   - Run 37 fixture (AC5): add `packages/core/src/engine/__fixtures__/run-37/` with a verify report, a review report and a base comparison reconstructed from run 37's stored data. Read the actual stored steps with `sqlite3 -readonly` on the real `state.db` for run 37 or from `spikes/evidence-format/`. If the stored data is not in the repo, build the fixture by hand from the mockup's facts and say so. A test renders it and compares it with `spikes/evidence-format/run-37-mockup.md` section by section: scorecard row, the Problems groups and their dot and title lines, the Decisions list and the Coverage rows. Define "equivalent" as the same headings, same dots and same item titles. Wording from the real agents will not match exactly, and the mockup's italic note and invented rows are not compared. Write that definition into the test.
5. Docs (DoD items 1 and 2): update `_memory/basicTruths/systemArchitecture.md` (the evidence step now builds the page from merged verify and review output) and check `repoStructure.md` for the new module. Note in `factory-design.md` sections 8.2 and 9 that the evidence step now follows `evidence-presentation.md`, or explain why none is needed. The worktree may bar memory edits (AGENTS.md); check it and record a reason if so.

### Verification plan

### Acceptance criteria

- AC1 (page order and empty groups). Test evidence: a unit test on `renderEvidenceMarkdown` asserts the heading order is Header, Scorecard, Problems, Check after merge, Decisions, Walkthrough, Coverage, then one collapsed `<details>`. A clean-run case asserts there is no `## Problems` heading and no group headings. A one-problem case asserts that only its group heading appears. Evidence: the vitest output naming the tests. Real-app check: render a page through the real daemon (below) and show its headings with `grep '^#'`.
- AC2 (scorecard). Unit tests for three cases: one item per cell, several items at the same severity (expects the worst item named and ", +2 more"), and mixed severities where the worst wins. They also cover a green cell reading as what was shown, and the Agent decisions cell formatted `🟡 2 · 🟢 5`. Evidence: the test names and assertions.
- AC3 (check after merge). Test: a requirement flagged as checkable only after merge yields both a 🟡 problem under Unobserved or weakly checked and a line in `## Check after merge`. When none is flagged, the section is absent.
- AC4 (disagreements). Test: verify reports pass and review lists a bug on the same requirement (and the reverse, review wrong and verify right). The problem's Comments line states the disagreement, and nothing in the page says "verify said" or "reviewer said" except through that comment. Also grep the full rendered page for "verify agent" or "reviewer" outside the collapsed narrative.
- AC5 (run 37 fixture). Test: render the run 37 fixture and compare it with `spikes/evidence-format/run-37-mockup.md` on the scorecard row, the Problems groups with dots and titles, the Decisions list and the Coverage rows. Evidence: the test output plus a diff of the rendered page against the mockup, pasted into the task notes, with every difference explained.

### Definition of done

- DoD1 (architecture docs): show the diff of `systemArchitecture.md` and `repoStructure.md`, or the recorded reason for no update.
- DoD2 (design reconciliation): show the `factory-design.md` diff, or the note saying why none is needed.
- DoD3 (tests): first run `pnpm --filter @factory/core exec vitest run src/engine/evidence src/engine/review src/engine/verify-report src/engine/base-tests` (use the real package name from `packages/core/package.json`). Then run `pnpm -r test` once at the end and paste the summary line. Run `pnpm -r typecheck` and the lint script too. Run these with `export PATH="$HOME/.asdf/shims:$PATH"`.

### Edge cases

- No verify report (missing or invalid): scorecard and problems still render, and Verification gets a 🔴 or 🟡 item.
- No review: no review-derived problems and no crash.
- A problem with no requirements prints "no requirement".
- Empty `expected` is left out, and empty `comments` is left out.
- Markdown specials in titles are escaped.
- A round-2 bundle (`writeBundleEvidence`) keeps its `Earlier rounds` links, now inside the collapsed block.
- Zero commits and a missing base SHA.
- A very long proof is cut by `quoteProof`.
- An old stored review without problems and decisions parses and renders.

### Nearby features to re-check

- The `evidence_results` rows and notes (`formatEvidenceNotes`) must not change. Rerun the `engine.test.ts` evidence tests and `packages/daemon/src/http/evidence-results.test.ts`.
- The web app's current evidence view (`packages/web/src/lib/evidence.test.ts`, `TaskParts.test.tsx`) should still pass. Check whether it parses evidence.md; TASK-82.6 owns any changes there.
- Artifact links, frame links and the reserved names under `factory/` still resolve.

### Check in the running app

The repo's skill is `.claude/skills/verify-factory/SKILL.md`, which launches a scratch factoryd with its own home and port and never touches port 4747.

1. Run `launch.sh`, then `doctor.sh`.
2. Seed an agent run. `seed-agent-task.sh question` costs about $0.2 and carries the run through implement, verify, review and evidence with haiku. If the cost is not approved, say so and use the fallback. The fallback is to render the stored run 37 fixture through the engine's evidence step in an engine integration test (`engine.test.ts` style, fake runner). That fallback exercises `runEvidence` but not the daemon.
3. After the run reaches awaiting-human, fetch the evidence file with `drive.py api` (the HTTP response) and with `drive.py snap /p/vf-demo/t/<TASK> ...` (screenshot and ARIA snapshot of the task page). Save `evidence.md` from the run's evidence folder under the scratch home. Show `grep '^#'` of it for the order.
4. Because the web view is not yet updated (TASK-82.6), the screenshot may show the markdown unstyled. Say so.
5. Run `cleanup.sh`, then confirm that nothing is listening on the scratch port and that pid and port 4747 are unchanged.

Because this task changes a markdown renderer in core, the daemon check needs a real agent spend, and I will not run it without the operator's approval.

<!-- factory:end run 52 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 1672840c-604e-48e2-92c2-f60b1a51596f:
Changed: The evidence step now writes evidence.md in the new page order from merged verify and review output. Committed as b6ac42a on the task branch.

- New module `engine/evidence-page.ts` with pure functions for severity, problem merging, scorecard, decisions and coverage rows.
  - Review problems pass through. Verify results, walkthrough and base comparison add problems that fold into the review problem naming the same requirement (worse severity and most serious group win).
  - Where verify reported pass and review found a bug or gap on the same requirement, Comments say so without naming an agent.
  - Scorecard cells show worst severity, name the worst item and add ", +N more". The decisions cell reads like `🟡 2 · 🟢 5`.
- `renderEvidenceMarkdown` rewritten: header, scorecard, Problems, Check after merge, Decisions, Walkthrough, Coverage, then one collapsed `<details>` block (write-up, test rerun, base comparison, review, steps and cost, Results table, captured files, Earlier rounds). Empty groups, the Problems heading and Check after merge are left out when empty. `evidence_results` rows and `formatEvidenceNotes` are unchanged.
- New optional `checkAfterMerge` field on verify entries and review problems, with a prompt line each. A flagged item becomes a 🟡 Unobserved problem plus a Check after merge line.
- `engine.ts` passes the review's problems and decisions, run id, project slug and diff stat. `captureFactoryFiles` returns `diffStat`. Page constants are in `constants.ts`. The build config excludes `__fixtures__`.
- Run 37 fixture in `engine/__fixtures__/run-37/`, hand-built from the mockup because run 37's stored verify report has no method or proof and its stored review has no problems or decisions.
- Docs: `systemArchitecture.md`, `repoStructure.md` and a new "Built (TASK-82.5)" paragraph in `factory-design.md` section 8.2. Section 9 needs no change. There is no AGENTS.md in this worktree, so nothing barred the memory edits.
- Four old test assertions changed to the new layout: two in `engine.test.ts`, two in `evidence.test.ts`.

**Departures from the plan:**
- Method-versus-plan comparison is not built, because factory does not parse the plan's expected-methods list. Only a pass by method `none` or a qualified pass counts as weak.
- Plan edge cases do not share one Coverage row. Each reported check has its own row.

I did not touch `backlog/`. I started no background processes. The vitest processes still visible under `ps` belong to another worktree (TASK-74-r1).
Verified: **Tests**
- Narrow run: `pnpm --filter @factory/core exec vitest run src/engine/evidence src/engine/review src/engine/verify-report src/engine/base-tests` gave 6 files, 141 tests passed.
- Full run after the final change: `pnpm -r test` passed in core (953 passed, 3 skipped), daemon (262) and web (274).
- `pnpm -r typecheck` passes for core, daemon and web.
- There is no lint script in the repo, so none was run.
- The first full run had 2 failures, both in `engine.test.ts` and both assertions on the old page layout. I updated them and the rerun passed.

**By acceptance criterion**
- AC1 (page order): `evidence-page-render.test.ts` checks heading order, the clean-run case (no Problems or group headings), the one-problem case (only its group heading), and that Earlier rounds sit inside the collapsed block.
- AC2 (scorecard): `evidence-page.test.ts` covers one item per cell, three items at one severity ("first, +2 more"), mixed severities, green cells and the decisions cell.
- AC3 (check after merge): tests cover verify-flagged and review-flagged items, and the section is absent when nothing is flagged.
- AC4 (disagreements): the Comments line reads "Verify reported pass for AC 5; review found a problem here.". Review's own comments pass through unchanged. A test confirms no agent is named outside the collapsed block. Code cannot tell which side is right in a disagreement, so the reverse case (review wrong, verify right) gets the same neutral line plus whatever the review's own comment says.
- AC5 (run 37): the fixture test compares the rendered page with the mockup. Headings, scorecard dots, every problem's dot and title in each group, every decision, and every Coverage row's requirement and dot match. The one exception is AC 7's dot: yellow in the mockup, green on the page. The diff and an explanation of every difference are saved in the evidence folder.

**Not verified**
- The real-app check through a scratch factoryd was not run. It costs about $0.2 in agent spend, which the plan said needs approval, and the task says to leave live demos to the verify step. The 49 engine integration tests in `engine.test.ts` exercise `runEvidence` with a fake runner instead.
- `evidence-results.test.ts` in the daemon and the web evidence tests ran only as part of the full `pnpm -r test`, and passed.
Left: - Run the daemon check through the verify-factory skill (`launch.sh`, `doctor.sh`, `seed-agent-task.sh question`, `drive.py api` and `snap`, `cleanup.sh`). It needs approval for the agent spend. The web view shows the markdown unstyled until TASK-82.6.
- Check that `<details>` survives the web app's HTML sanitizer in `packages/web/src/lib/evidence.ts`. I did not inspect its tag allowlist, so TASK-82.6 should confirm it.
- Compare each result's method with the method the approved plan names, and give the plan's edge cases a shared Coverage row.
- Add the run 37 diff and the differences note to the task notes. I could not write them there.
Evidence: /Users/josh/.factory/runs/52/evidence/run37-rendered-page.md: the page rendered from the run 37 fixture
/Users/josh/.factory/runs/52/evidence/run37-rendered-vs-mockup.diff: unified diff of that page against spikes/evidence-format/run-37-mockup.md
/Users/josh/.factory/runs/52/evidence/run37-differences-explained.md: every difference in that diff explained, plus the definition of "equivalent"
/Users/josh/.factory/runs/52/evidence/run37-rendered-headings.txt: `grep '^#'` of the rendered page, showing the page order
/Users/josh/.factory/runs/52/evidence/narrow-tests.log: narrow vitest run (evidence, review, verify-report, base-tests), 141 passed
/Users/josh/.factory/runs/52/evidence/full-test.log: `pnpm -r test` output, web 274, core 953, daemon 262 passed
/Users/josh/.factory/runs/52/evidence/typecheck.log: `pnpm -r typecheck` output, all three packages done with no errors

Review of run 52 by opus: blocks merging
Page order, scorecard and the run 37 comparison look right, but two merge rules give wrong page content. Requirements whose text before the colon matches, such as two "Description: …" items, get matched to each other, which can put false "Verify reported pass" comments on the page and attach problems to the wrong Coverage rows. Review problems flagged check-after-merge keep their own severity and group instead of becoming yellow Unobserved items (acceptance criterion 3); the running-daemon check was also not done because the spend was not approved.

Fix round 2 (review), session 1672840c-604e-48e2-92c2-f60b1a51596f:
Changed: Round 2 fixes, committed as 40398a6.

- **Requirement matching (finding 1):**
  - `requirementKeys` in `evidence-page.ts` now gives "AC 5" or "DoD 1" for numbered items, with one key per number for names like "DoD 1 and 2". Anything else matches on its whole normalized text.
  - "Description: a" and "Description: b" no longer match each other, so false disagreement comments and wrong Coverage rows are gone.
  - A verify failure for DoD 2 now folds into a review problem named "DoD 1 and 2".
  - The base-comparison problem is keyed to the real test-rerun check's name, and the special case in Coverage is removed.
- **Check after merge from review (finding 2 and AC3):**
  - A review problem with `checkAfterMerge` is now forced to yellow under Unobserved or weakly checked, whatever severity the review gave.
  - The Check after merge list has one line per requirement.
  - The design doc is updated to say so.
- **Severity (finding 3):**
  - Tests that fail only on this change are now a red problem under Wrong or missing (Correctness).
  - Tests not compared with base stay yellow under Unobserved or weakly checked.
  - A failing check is now red unless the base comparison explains it. The run 37 test-rerun row stays yellow because it is explained that way.
- **Weak tests (finding 6):** the "names no agent" test now also rejects "verifier".
- **New tests:** shared prefixes, "DoD 1 and 2", a red failing check, review-flagged check after merge, and new failures as red.

**Not changed:**
- Finding 4 (a merged problem keeps the review's title when verify raises its severity): minor, left as is.
- Finding 5 (Coverage proof falls back to unlinked artifact paths): minor, left as is.
- Method-versus-plan comparison and a shared edge-case Coverage row are still not built. The reviewer says the operator should agree to leaving them out.
Verified: - `pnpm -r test`: core 956 passed (3 skipped), daemon 262, web 274.
- `pnpm -r typecheck`: passes in all three packages.
- There is no lint script in the repo.
- The run 37 mockup comparison still passes unchanged (headings, scorecard dots, problem and decision titles, Coverage dots with only AC 7 differing).
- The `evidence-page.test.ts` and render tests changed in this round passed in a targeted run before the full run (78 tests).
Left: - The check in the running daemon is still not done. It needs approval for about $0.2 of agent spend, and the plan leaves it to the verify step.
- The operator should confirm that skipping the plan-method comparison and the shared edge-case Coverage row is acceptable.
Evidence: /Users/josh/.factory/runs/52/evidence/round-2/full-test.log: `pnpm -r test` after the fixes, web 274, core 956, daemon 262 passed
/Users/josh/.factory/runs/52/evidence/round-2/typecheck.log: `pnpm -r typecheck` after the fixes, all three packages done with no errors

Review of run 52 by opus: nothing blocks merging
Both round-1 blocking findings are fixed and tested. Requirements now match on their id or their whole text, so ones that share a prefix stay apart, and review problems flagged check-after-merge are forced to yellow under Unobserved with one Check after merge line per requirement. What remains is minor (merged titles, slightly differing names failing to fold, weak run 37 text checks); the running-daemon check is still unrun because the spend was not approved.

Evidence for run 52: 8 pass, 4 fail
Failing: DoD 1, DoD 2, check 3, check 4
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-82.5?run=52

Fix round 3 (human comment), session 1672840c-604e-48e2-92c2-f60b1a51596f:
Changed: No code changes this round. The reviewer said none was needed and asked for the verify step to rerun. The work is still at commit 40398a6 and the working tree is clean.
Verified: Nothing new was run. The last checks are the round 2 results: `pnpm -r test` passed (core 956, daemon 262, web 274) and `pnpm -r typecheck` passed. Their logs are in the round-2 evidence folder.
Left: 
Evidence: No files were saved this round. Round 2's test and typecheck logs are in /Users/josh/.factory/runs/52/evidence/round-2.

Review of run 52 by opus: nothing blocks merging
Round 2 left no blocking findings, and the earlier round-1 fixes for requirement matching and check-after-merge severity are still in place. All five acceptance criteria and the three definition-of-done items are met, and a live scratch daemon run now confirms the page order and the disagreement comment; the check-after-merge path was not seen live. The CLAUDE.md edit in commit 5efac8d is outside the task's scope and the operator should confirm it belongs in this branch; the other open items are minor and carried over.

Evidence for run 52: 12 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-82.5?run=52
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T04:52:56Z

---

executor: factory
run: 52
plan: waiting for approval

---

author: factory
created: 2026-12-10T05:04:15Z

---

executor: factory
run: 52
plan: approved by web

---

author: factory
created: 2026-12-10T05:04:16Z

---

executor: factory ab97c79-dirty
run: 52
starting: implement

---

author: factory
created: 2026-12-10T14:27:03Z

---

executor: factory
run: 52
sent back by: web
fix round: 3
comment: no code change necessary; triggering re-run of verify step which has updated instructions

---

author: factory
created: 2026-12-10T15:04:43Z

---

executor: factory
run: 52
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-10T16:08:17Z

---

executor: factory
run: 52
resumed by: web
from step: verify

---

author: factory
created: 2026-12-10T16:25:13Z

---

executor: factory
run: 52
aborted by: web
session stopped in state: verify

---

author: factory
created: 2026-12-10T16:29:55Z

---

executor: factory
run: 52
resumed by: cli
from step: verify

---

author: factory
created: 2026-12-10T16:32:11Z

---

executor: factory
run: 52
blocked: verify
reason: verify changed the worktree, which it may not (it may write only to the evidence folder). The changes may come from the agent, the test rerun or the dev server: CLAUDE.md

---

author: factory
created: 2026-12-10T18:12:47Z

---

executor: factory
run: 52
resumed by: cli
from step: verify

---

author: factory
created: 2026-12-10T18:16:06Z

---

executor: factory
run: 52
merged: 727010ad46797e5df222878a7f21624b58e4ff74
branch: feature/TASK-82
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 52 (branch factory/TASK-82.5-r1) into feature/TASK-82 as commit 727010ad46797e5df222878a7f21624b58e4ff74.

Round 1:
Changed: The evidence step now writes evidence.md in the new page order from merged verify and review output. Committed as b6ac42a on the task branch.

- New module `engine/evidence-page.ts` with pure functions for severity, problem merging, scorecard, decisions and coverage rows.
  - Review problems pass through. Verify results, walkthrough and base comparison add problems that fold into the review problem naming the same requirement (worse severity and most serious group win).
  - Where verify reported pass and review found a bug or gap on the same requirement, Comments say so without naming an agent.
  - Scorecard cells show worst severity, name the worst item and add ", +N more". The decisions cell reads like `🟡 2 · 🟢 5`.
- `renderEvidenceMarkdown` rewritten: header, scorecard, Problems, Check after merge, Decisions, Walkthrough, Coverage, then one collapsed `<details>` block (write-up, test rerun, base comparison, review, steps and cost, Results table, captured files, Earlier rounds). Empty groups, the Problems heading and Check after merge are left out when empty. `evidence_results` rows and `formatEvidenceNotes` are unchanged.
- New optional `checkAfterMerge` field on verify entries and review problems, with a prompt line each. A flagged item becomes a 🟡 Unobserved problem plus a Check after merge line.
- `engine.ts` passes the review's problems and decisions, run id, project slug and diff stat. `captureFactoryFiles` returns `diffStat`. Page constants are in `constants.ts`. The build config excludes `__fixtures__`.
- Run 37 fixture in `engine/__fixtures__/run-37/`, hand-built from the mockup because run 37's stored verify report has no method or proof and its stored review has no problems or decisions.
- Docs: `systemArchitecture.md`, `repoStructure.md` and a new "Built (TASK-82.5)" paragraph in `factory-design.md` section 8.2. Section 9 needs no change. There is no AGENTS.md in this worktree, so nothing barred the memory edits.
- Four old test assertions changed to the new layout: two in `engine.test.ts`, two in `evidence.test.ts`.

**Departures from the plan:**
- Method-versus-plan comparison is not built, because factory does not parse the plan's expected-methods list. Only a pass by method `none` or a qualified pass counts as weak.
- Plan edge cases do not share one Coverage row. Each reported check has its own row.

I did not touch `backlog/`. I started no background processes. The vitest processes still visible under `ps` belong to another worktree (TASK-74-r1).
Verified: **Tests**
- Narrow run: `pnpm --filter @factory/core exec vitest run src/engine/evidence src/engine/review src/engine/verify-report src/engine/base-tests` gave 6 files, 141 tests passed.
- Full run after the final change: `pnpm -r test` passed in core (953 passed, 3 skipped), daemon (262) and web (274).
- `pnpm -r typecheck` passes for core, daemon and web.
- There is no lint script in the repo, so none was run.
- The first full run had 2 failures, both in `engine.test.ts` and both assertions on the old page layout. I updated them and the rerun passed.

**By acceptance criterion**
- AC1 (page order): `evidence-page-render.test.ts` checks heading order, the clean-run case (no Problems or group headings), the one-problem case (only its group heading), and that Earlier rounds sit inside the collapsed block.
- AC2 (scorecard): `evidence-page.test.ts` covers one item per cell, three items at one severity ("first, +2 more"), mixed severities, green cells and the decisions cell.
- AC3 (check after merge): tests cover verify-flagged and review-flagged items, and the section is absent when nothing is flagged.
- AC4 (disagreements): the Comments line reads "Verify reported pass for AC 5; review found a problem here.". Review's own comments pass through unchanged. A test confirms no agent is named outside the collapsed block. Code cannot tell which side is right in a disagreement, so the reverse case (review wrong, verify right) gets the same neutral line plus whatever the review's own comment says.
- AC5 (run 37): the fixture test compares the rendered page with the mockup. Headings, scorecard dots, every problem's dot and title in each group, every decision, and every Coverage row's requirement and dot match. The one exception is AC 7's dot: yellow in the mockup, green on the page. The diff and an explanation of every difference are saved in the evidence folder.

**Not verified**
- The real-app check through a scratch factoryd was not run. It costs about $0.2 in agent spend, which the plan said needs approval, and the task says to leave live demos to the verify step. The 49 engine integration tests in `engine.test.ts` exercise `runEvidence` with a fake runner instead.
- `evidence-results.test.ts` in the daemon and the web evidence tests ran only as part of the full `pnpm -r test`, and passed.
Left: - Run the daemon check through the verify-factory skill (`launch.sh`, `doctor.sh`, `seed-agent-task.sh question`, `drive.py api` and `snap`, `cleanup.sh`). It needs approval for the agent spend. The web view shows the markdown unstyled until TASK-82.6.
- Check that `<details>` survives the web app's HTML sanitizer in `packages/web/src/lib/evidence.ts`. I did not inspect its tag allowlist, so TASK-82.6 should confirm it.
- Compare each result's method with the method the approved plan names, and give the plan's edge cases a shared Coverage row.
- Add the run 37 diff and the differences note to the task notes. I could not write them there.

Round 2:
Changed: Round 2 fixes, committed as 40398a6.

- **Requirement matching (finding 1):**
  - `requirementKeys` in `evidence-page.ts` now gives "AC 5" or "DoD 1" for numbered items, with one key per number for names like "DoD 1 and 2". Anything else matches on its whole normalized text.
  - "Description: a" and "Description: b" no longer match each other, so false disagreement comments and wrong Coverage rows are gone.
  - A verify failure for DoD 2 now folds into a review problem named "DoD 1 and 2".
  - The base-comparison problem is keyed to the real test-rerun check's name, and the special case in Coverage is removed.
- **Check after merge from review (finding 2 and AC3):**
  - A review problem with `checkAfterMerge` is now forced to yellow under Unobserved or weakly checked, whatever severity the review gave.
  - The Check after merge list has one line per requirement.
  - The design doc is updated to say so.
- **Severity (finding 3):**
  - Tests that fail only on this change are now a red problem under Wrong or missing (Correctness).
  - Tests not compared with base stay yellow under Unobserved or weakly checked.
  - A failing check is now red unless the base comparison explains it. The run 37 test-rerun row stays yellow because it is explained that way.
- **Weak tests (finding 6):** the "names no agent" test now also rejects "verifier".
- **New tests:** shared prefixes, "DoD 1 and 2", a red failing check, review-flagged check after merge, and new failures as red.

**Not changed:**
- Finding 4 (a merged problem keeps the review's title when verify raises its severity): minor, left as is.
- Finding 5 (Coverage proof falls back to unlinked artifact paths): minor, left as is.
- Method-versus-plan comparison and a shared edge-case Coverage row are still not built. The reviewer says the operator should agree to leaving them out.
Verified: - `pnpm -r test`: core 956 passed (3 skipped), daemon 262, web 274.
- `pnpm -r typecheck`: passes in all three packages.
- There is no lint script in the repo.
- The run 37 mockup comparison still passes unchanged (headings, scorecard dots, problem and decision titles, Coverage dots with only AC 7 differing).
- The `evidence-page.test.ts` and render tests changed in this round passed in a targeted run before the full run (78 tests).
Left: - The check in the running daemon is still not done. It needs approval for about $0.2 of agent spend, and the plan leaves it to the verify step.
- The operator should confirm that skipping the plan-method comparison and the shared edge-case Coverage row is acceptable.

Round 3:
Changed: No code changes this round. The reviewer said none was needed and asked for the verify step to rerun. The work is still at commit 40398a6 and the working tree is clean.
Verified: Nothing new was run. The last checks are the round 2 results: `pnpm -r test` passed (core 956, daemon 262, web 274) and `pnpm -r typecheck` passed. Their logs are in the round-2 evidence folder.

Review: nothing blocked merging. Round 2 left no blocking findings, and the earlier round-1 fixes for requirement matching and check-after-merge severity are still in place. All five acceptance criteria and the three definition-of-done items are met, and a live scratch daemon run now confirms the page order and the disagreement comment; the check-after-merge path was not seen live. The CLAUDE.md edit in commit 5efac8d is outside the task's scope and the operator should confirm it belongs in this branch; the other open items are minor and carried over.
<!-- SECTION:FINAL_SUMMARY:END -->
