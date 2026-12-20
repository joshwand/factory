# Evidence presentation

How a run's evidence page is laid out for the human's review, and what the verify and review
steps must produce to fill it. This refines design sections 8.2 (presenting the work) and 9 (the
task page) in `factory-design.md`. Agreed with the user on 2026-12-08 (decision-3); the worked example is
`spikes/evidence-format/run-37-mockup.md` (run 37, vsagent TASK-172).

## Goals

The page serves four reviewer goals, in no particular order:

1. Confirm that verify and review checked the whole of the requirements: every acceptance
   criterion, every Definition of Done item, requirements stated only in the description, and
   the edge cases the plan listed.
2. Surface the gaps, decisions and ambiguities that need human judgment.
3. Show the user flows, so the reviewer sees what the user will experience in each scenario.
4. Let the reviewer check that what was built matches what they meant, since a spec is
   imperfect and seeing the result with real data can change the right decision.

Who said what (verify agent or reviewer) does not matter to the reader. The page merges their
output and does not attribute it.

## Assumptions

- The reviewer approves 90% or more of runs as-is. The page is built so a clean run reads in
  seconds, and a problem run shows its problems first. This is untested: none of the four
  mocked-up runs (21, 30, 36, 37) came out clean under this format. The first run produced in
  this format is the happy-path test (user, 2026-12-09).
- Later, factory computes an auto-merge score and the user sets a threshold above which runs
  merge without review. The scorecard is the natural input. No slot for it until that work
  starts.
- The page is read-only for now. Replying per item (accept a proposed fix, overrule an agent
  decision) comes later, with replies batched and sent together like a pull request review
  (design section 9, "Later"). Item blocks are shaped to take a reply control under each.

## Page order

1. Header: task id and title; run, project, branch, commit count, files and lines changed.
2. Scorecard.
3. Problems, grouped, most serious first. The heading is left out when there are none, and
   each group is left out when empty.
4. Check after merge, when any requirement can only be checked after merge.
5. Decisions the agent made.
6. Walkthrough.
7. Coverage.
8. Collapsed: the verify and review narrative, step durations and cost, factory's git
   captures, the full file list.

Walkthrough and coverage stay open on a clean run (user, 2026-12-08).

## Severity

One three-level scale, shown as colored dots. Markdown has no color primitive, so these dots
are the one place emoji are used (user, 2026-12-08).

- 🔴 Blocks the merge, or changes what was built.
- 🟡 Should be settled; may become a follow-up.
- 🟢 Minor, or passed.

The dot on a problem, the scorecard cell it feeds and its coverage row agree.

## Scorecard

One table row with five cells. Each cell is a dot plus a few words that name the gap itself,
not its topic area ("proxy failures log no cause", not "proxy logging"). A green cell says what
was shown ("all criteria pass").

| Cell | Covers |
| --- | --- |
| Correctness | Bugs: the change does something wrong |
| Completeness | Acceptance criteria and description requirements done in full |
| Verification | How strongly the results were shown; unobserved flows, unchecked edge cases |
| Compliance | Definition of Done items and the repo's standing rules (CLAUDE.md, AGENTS.md) |
| Agent decisions | Count of decisions the agent made, by severity: `🟡 2 · 🟢 5` |

A cell takes the worst severity among its items and names the worst item; when several share
that severity it adds a count ("memory not updated, +2 more").

An item that fits more than one cell or group goes to the most serious one only: a bug that
also leaves a criterion incomplete is a Correctness item under Wrong or missing.

## Problems

Three groups, in this order:

- **Wrong or missing**: a bug, or a required item not done.
- **Incomplete**: done in part, or met in wording but not in intent.
- **Unobserved or weakly checked**: not shown at all, shown only by code reading where the
  item needs more, or proved by a test that could not fail.

A requirement that can only be checked after merge (for example "the next real implement step
behaves differently") is a 🟡 problem under Unobserved or weakly checked, and also a line in
the Check after merge list below (user, 2026-12-09).

Each problem is a block:

```
🔴 **<sentence with a subject saying what is wrong>** · <requirements, each as id: short name>

- Expected: <what the requirement or plan called for>
- Actual: <what the run did or showed>
- Comments: <only when it adds something>
- Proposed fix: <what would resolve it>
```

The Problems section opens with one line saying proposed fixes have not been made; the
reviewer adopts them in a send-back or leaves them. Expected may be left out when there is
nothing to compare against. A problem may name several requirements, or none ("no
requirement") when it is a defect the spec did not anticipate.

When verify and review disagree, or the evidence shows one of them was wrong (a review
finding about a missing artifact that exists), the page says so in that item's Comments rather
than silently keeping one side.

## Check after merge

One line per requirement that cannot be checked before merge: what to check, and when or where
it becomes checkable. On Approve, each line becomes a follow-up task, so the check is not lost
once the run is closed.

## Decisions the agent made

Choices already in the change that the reviewer may overrule: readings of an ambiguous
requirement, scope calls (what was included or left out), user-visible formats, and changes the
task did not ask for (refactors, extra safety, changed log or message formats). One bullet each:

```
- 🟡 **<the decision, as a sentence>** · <requirement id>: <short name>. <one line of context>
```

A decision not tied to a requirement ends with "Not asked for." This list does not repeat
Problems: a choice that is plainly wrong is a problem. It lists only choices that change
behavior or text; keeping existing behavior is not a decision.

## Walkthrough

One section per user scenario. The scenarios come from the verification plan, which the
operator approves before coding (user, 2026-12-08; with decision-1 the plan step writes it).
Each scenario has a one-line spec and a table of steps, one frame per step: a screenshot,
recording, terminal session or log excerpt, captured from the real app with real data. A step
the run did not capture says **Not observed** and what the frame needed to show.

The kind of frame for each scenario is the repo's choice, stated in its verification skill;
factory's format only needs step, frame and caption (user, 2026-12-08). The "user" is whoever
meets the change: for a prompt change it is the agent that receives the prompt, and a frame
is the prompt as sent or a transcript of what the agent did. Each step has its own caption
field, so a screenshot does not need an extra row.

A frame captured outside the run (for example an operator's later check on the run's commit)
may be shown, labeled with who captured it, when, and at which commit. Its Method in Coverage
is "observed after the run".

A repo that gives verify no documented way to drive the real app (a verification skill, or
instructions in CLAUDE.md or AGENTS.md) cannot produce a walkthrough, so verify blocks the run
and says what is missing (user, 2026-12-08, refined 2026-12-09). A repo with a harness but no
skill, such as vsagent's `scripts/verify-cloud`, passes if its guidance says how to use it.

## Coverage

One row per requirement: each acceptance criterion and Definition of Done item, each
requirement found only in the description, each edge case the plan listed, the test rerun and
other named checks.

| Column | Content |
| --- | --- |
| Requirement | id and short name |
| Status | dot plus word: pass, fail, not met, not reported, not applicable, flaky (failed then passed on rerun), reason wrong (a recorded reason that the evidence contradicts), or a qualified pass such as "pass, not observed in the real app" |
| Method | observed (watched in the real app), test (assertion cited), read (code or diff), none |
| Proof | the test name and assertion, a diff hunk, a frame, or a file; quoted, not only linked |
| Review | what review found for this row, including where review was wrong |

Edge cases from the plan share one row per scenario or area, expandable to one row each, so
a long plan does not bury the criteria.

The approved verification plan sets the expected method for each requirement. A result shown
by that method, or a stronger one, is 🟢 (user, 2026-12-09). A result shown by a weaker method
than the plan named is 🟡 (built in TASK-122.6: `expectedMethods` from the plan step, compared by `METHOD_STRENGTH` in `assess`). When the plan named no method, a pass shown only by test or reading,
on a requirement whose point is user-visible behavior, is 🟡.

## Proof rules

- A diff hunk (file and line range at the run's commit) is valid proof for a requirement about
  docs, config or code structure. Factory checks it the way it checks artifact files. This
  replaces failing such items for citing no file (TASK-63).
- Test proof names the test and quotes the assertion; "71 passed" alone shows only that tests
  ran.
- Test failures in the rerun are compared with the base commit by factory, and reported as
  already failing on base or new.
- A check with no exit code and an empty log (a typecheck that printed nothing) is "pass"
  only when the log records the command and its exit code; otherwise "not reported".

## What this asks of the steps

- Verification plan: adds a scenario list (user flows, including error and empty cases), each
  with its steps, and names the expected method (observed, test, read) for each requirement.
- Verify: captures the walkthrough frames through the repo's verification skill; reports per
  requirement a status, method, proof excerpt and note; lists the decisions it can see in the
  diff.
- Review: reports problems in the expected/actual/proposed-fix shape with a severity and a
  requirement reference, and the agent decisions it found; it does not re-judge every criterion.
- Factory: turns Check after merge lines into follow-up tasks on Approve; merges verify and review output, de-duplicates, computes the scorecard, runs failing
  tests on base, checks diff-hunk citations, renders the page.

## Web layout status

Built (TASK-82.6): the task page shows the layout above. Dots, problem blocks (each with an
empty reply slot for the later reply control), inline walkthrough frames with captions and the
collapsed file list are done in `packages/web`. The web app finds these shapes in the sanitized
HTML with markers in one block at the top of `packages/web/src/lib/evidence.ts`; when a marker
is missing the page stays plain markdown. The cost is drift: renaming a heading or changing
the table columns in core's `renderEvidenceMarkdown` drops the layout until the markers change.
If drift becomes a problem, core can emit structured data or HTML instead, which would change
the evidence.md format.
