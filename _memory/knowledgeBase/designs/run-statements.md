# Run statements

Status: agreed with the user on 2026-12-13; build steps 1, 2, 3 and 5 and subtask 6.1 are built (TASK-122.1, TASK-122.2, TASK-122.3, TASK-122.4, TASK-122.6 and TASK-122.7, see Build decisions); the rest is not built. The work is TASK-122 and its
subtasks, in the build order below. When built, it replaces the report formats in `factory-design.md` section 8.3 and feeds the page in
`evidence-presentation.md`. The page layout of decision-3 stays, with one change: the Problems
groups "Wrong or missing" and "Incomplete" become one group (see Scorecard).

## Problem

Each step of a run returns its own report format, and each format includes prose that repeats
the structured part for the next reader. In nine past runs (63, 65, 66, 69, 71, 72, 77, 78, 80)
verify write-ups repeated their structured entries for an estimated 65 to 90% of their length
and reviews for 70 to 75%. The same runs showed failures that come from the separate formats:

- A send-back from the operator replaces the review text as the fix step's input, so open review
  findings are dropped. In run 72 round 3 the fix agent never saw an open finding, and the next
  review raised it to red.
- Reviewers cannot see what the operator said. Run 72 round 4: "The repo has no record of an
  operator request", about a change the operator had asked for.
- A requirement the operator adds in a send-back is not recorded as a requirement. Run 72: four
  later rounds listed the requested work as a decision "not asked for".
- Open items are written out again every round. Run 72 repeats "DoD out of scope" in 7 rounds.
- Findings in the review prose do not always reach the page. Run 80's review prose names a
  hardcoded fallback in `api-routes.ts` that is absent from Problems.
- One invalid entry discards a whole report (run 78).

## Model

Everything said about a run after the plan is a statement. Verify, review, fix, the operator and
factory all write the same record. Each statement is written once, and later statements refer to
earlier ones by id.

### The parts of a statement

| Part | What it is | Who reads it |
| --- | --- | --- |
| kind | One of the five kinds below | The page, to pick the section |
| title | One sentence with a subject | Scorecard, lists |
| body | Markdown, free form | People, and an agent when its prompt lists the statement |
| about | A list of the things it concerns: other statements, places in the diff, proof files, a step of the run. May be empty | The page (grouping), the fix prompt |
| reply to | A list of earlier statements it answers. A reply never replaces what it answers | Threads, to work out which problems and choices are open |
| replaces | A list of earlier statements of the same kind that this one stands in for from now on | Changing a statement |
| next | Who has to act on it: fix, verify, operator or later. Empty when nobody has to | The engine, to route it |
| status | Only on a verdict: what it says about the statements it replies to | Approve, coverage, threads |
| severity | Red, yellow or green, only on problems and choices | Scorecard, ordering |
| proof | A list of citations. Each is a file in the evidence folder, a diff hunk or the whole diff, with the method (observed, test, read) and a quoted excerpt | Factory's proof checks, coverage |
| data | A few machine-read values, only where factory's code needs them. The one known case is the test rerun: command, exit code and failing test names | Factory's base comparison |

Factory adds the id, the author (step and model, or operator, or factory), the step that produced
it, the round and the time. Agents never invent ids. The prompt lists the statements an agent may
answer or cite, each with a short id, and factory rejects a statement that refers to an id it did
not give out. From earlier rounds, the listed statements are the run's open problems and choices
(see Threads) and the operator's statements. Verdicts and notes from earlier rounds are not passed
forward in the prompt. An agent that needs them reads the run's statements file (see Threads).
Verify also gets every should each round, as the current list of requirements to judge. Factory
checks each statement separately and keeps the valid ones.

Every step's output is a short `summary` for the task notes and the merge message, plus a list of
statements.

### Kinds

| Kind | Meaning | Examples |
| --- | --- | --- |
| should | Something the change has to satisfy | An acceptance criterion, a Definition of Done item, a scenario step of the approved plan, "the test command passes" |
| verdict | A judgment of earlier statements: whether a should is met, whether a problem is addressed, whether a choice stands, whether another verdict is right | "AC 2 passes, observed, frame 3"; a walkthrough row; the test rerun; "finding addressed"; "overruled, do X" |
| problem | Something wrong, missing, or not shown | A bug; "Safari was not tested"; "turn limit reached" |
| choice | A decision in the change that could have gone another way, which the operator may overrule | "Detects a newer build by file mtime" |
| note | Context that asks for nothing | How verify drove the app; "checked the sanitizer settings, they match"; cost; a pointer to another task |

The kinds follow what the reader does with a statement and where the page puts it. They do not
follow which step wrote it or how that step's prompt is worded.

A verdict always replies to something, and its status vocabulary depends on what it replies to:

- On a should: today's status strings (pass, fail, not met, qualified pass and the others), stored
  in full. The limit of a qualified pass goes in the title. A walkthrough step that was not captured
  is "not reported" with no proof.
- On a problem or choice: see Threads.
- On another verdict: agree or disagree, with the should in `about`. Both verdicts stay on the page.

One verdict has one status. When one answer covers several statements with different outcomes,
the author writes one verdict for each outcome.

### Shoulds

Factory writes the shoulds. Agents do not.

- Before verify starts, from the task: each acceptance criterion and Definition of Done item, with
  its kind, number and text.
- From the approved plan: each scenario step and each expected method (this needs the plan step to
  return them as a list; see Checked in the code).
- Its own: "merges cleanly with the target branch", "the test command passes", "the repo documents
  how to drive the app", "the change follows the repo's standing rules (CLAUDE.md, AGENTS.md)".

A requirement that is only in the task description becomes an acceptance criterion at the plan
step, which proposes criteria for the operator to approve today.

An agent that thinks a requirement is missing writes a problem ("the plan does not cover a run with
only answered questions"). The operator decides whether it becomes a should.

Verify judges every should again in every round, so a verdict on a should belongs to its round and
does not go stale when a later round rewrites the code. Each should has one effective status per
round: the round's verdict from verify, unless factory or review disagreed with it, in which case
it is not met. Approve ticks a task item only when its should's effective status is a plain pass
and the item's text is unchanged, as today. A qualified pass counts as met, is not ticked, and
produces a weak-pass problem, as today.

### Who acts next

| Next | Effect |
| --- | --- |
| (empty) | Shown, no action |
| fix | Goes to the fix agent in the next fix round |
| verify | Goes to verify in the next round, which must answer with a verdict |
| operator | Waits for the operator: a ruling, an action such as resume or retry, or something only they can close |
| later | Not for this run: something that can only be checked after merge, or follow-up work outside the task. The operator picks on the page which of these become follow-up tasks on Approve (user, 2026-12-13) |

`next` has one value. A problem that says "fix this, or confirm it is intended" is addressed to
fix, and the operator can close it by accepting it as it is.

An automatic fix round starts only when an open red problem has `next: fix`. Today the review's
`blocking` flag starts it, which in run 71 started two fix rounds for a criterion only the operator
could close. The words "blocked merging" in the task notes and merge message then mean that an open
red problem exists, whoever it is addressed to.

### Threads

A problem or choice is open until a verdict closes it. The statuses, by author:

- Fix agent: addressed (a claim, which does not close the thread), or declined with a reason.
- Review or verify in a later round: confirmed (closes), partly addressed, not addressed. "Not
  addressed" on a closed thread reopens it, which covers a later round undoing an earlier fix.
- Operator: accepted as it is (closes), or overruled. Factory refuses an overrule with an empty
  body, because it has to say what behavior is wanted. In run 72, "reverse these decisions" was read
  the wrong way and cost two rounds.
- The statement's author, or the operator on any statement: withdrawn (closes).

A thread is closed when its latest verdict from review, verify, the operator or its author closes
it. Open threads stay in view in every later round by id, and nobody rewrites them: a round's
agents get the open threads in their prompt and answer them. Approve closes what is still open and
records that the operator approved with those items open.

Each round factory also writes every statement of the run so far, closed and replaced ones
included, to a file in the run's evidence folder, and the prompts say where it is (user,
2026-12-13). An agent reads it when the statements listed in its prompt are not enough. The main
case is a reviewer who sees that a later change has undone an earlier fix: it finds the closed
problem in the file and reopens it by id. Factory accepts a reference to any statement id of the
same run, checked against the table.

Factory writes problems of its own from the round's verdicts: "AC 3 is not met", "AC 3 is only
weakly shown", "the test also fails on the base commit, so this change did not cause it". Each
round it checks the ones it wrote before. One that the new verdicts no longer produce gets a
"confirmed" verdict from factory and closes. One that still applies stays open, with no new row.

### Changing a statement

A statement is never edited or deleted. A change is a new statement, with a new id, that names the
old one in `replaces`.

| Change | Recorded as |
| --- | --- |
| A reviewer raises a problem's severity or rewords it | A new problem that replaces the old one |
| One finding becomes two, or two become one | New problems that replace the old ones; `replaces` is a list |
| The operator corrects or clarifies an acceptance criterion | A new should that replaces the old one |
| The operator splits a criterion | Several new shoulds that each replace the old one |
| The operator deletes a criterion | A "withdrawn" verdict on its should |

Rules:

- A problem or choice can be replaced by the role that wrote it or by the operator. A should can be
  replaced or withdrawn only by the operator. Factory checks the author and rejects a statement
  whose `replaces` it does not allow.
- Earlier verdicts stay with the old statement as history. The new statement starts open.
- A reference in `about` to a replaced statement is read as a reference to what replaced it.
- A replaced or withdrawn should counts from the next round. In the round where the change is made,
  the page shows the old should as replaced and the new ones as not yet judged.

There is no thread id. A thread is the chain of replies and replacements, named by its first
statement. The page shows the latest version and keeps the history behind it.

### Operator changes to requirements and the task file

Backlog stays the canonical list of acceptance criteria and Definition of Done items. When the
operator adds, changes, splits or withdraws a should that came from the task, on the page, factory
writes the change to the task (user, 2026-12-13). Rules:

- **Both lists, on the task only.** A task's acceptance criteria and its own Definition of Done
  items are both editable from the page. The project's `definition_of_done` defaults in the Backlog
  config are out of scope: factory never reads them for this and never changes them (user,
  2026-12-13). Backlog copies the defaults into a task when it creates the task, so an item that
  began as a default is edited like any other item on that task and other tasks are unaffected.
- **Its own input.** Factory does not read requirements out of free text. The reply form produces a
  comment, which later rounds see. A requirement change is made with an input on the page that
  takes one line of checkable text and refuses an empty line, several lines, or text identical to
  an existing item, saying why.
- **A held or failed write blocks.** The send-back is refused with the reason and nothing is
  recorded, so the run and the task cannot disagree (user, 2026-12-13).
- **Numbers stay current.** Removing or splitting an item renumbers the others. After each write
  factory reads the task again and updates the number stored on each should, matching by text, so
  Approve ticks the right items.
- **Withdrawal removes the item** from the task.
- **Edits made in the task file directly are picked up.** At the start of each round factory reads
  the task and compares it with its shoulds. A changed item becomes a replacing should, a removed
  one is withdrawn and a new one is added, all recorded as the operator's.
- Task files are written in the project's main checkout, as today, whatever branch the run targets.

What the code does today, and so what build step 6 has to add:

| Gap | Today |
| --- | --- |
| Editing Definition of Done items | Done in TASK-122.8: `editDefinitionOfDone` in the Backlog adapter removes and adds items of the task's own list, checking number and text, held like other writes and committed on the base branch. It cannot amend: the CLI has `--dod` and `--remove-dod` but no flag that replaces the list, so an item cannot be reworded in place (rejected: remove plus re-add, which moves the item to the end and loses its check; also rejected: remove the item and every later item, re-add them in order and restore the earlier checks with `--check-dod`, which keeps order but loses the checks of later items unless restored in a second call. The operator was shown the first two options and chose to drop amend, in the TASK-122.8 implement step on 2026-12-13, so acceptance criteria 1 and 5 lose "amend"). The project config defaults are never touched |
| Refusing a send-back on a held write | The plan-approval path blocks the run on a held criteria write (`writeApprovedCriteria`). A send-back has no such path |
| Keeping numbers current | Numbers are read once from the task. `passedItemNumbers` skips an item whose number and text no longer match, so a stale number loses the tick without a message |
| Noticing direct task edits | The watcher compares status, assignees and title (`diffTasks`) and stores the raw task, but does not compare criteria or Definition of Done items |
| The requirement input | Does not exist |

### Scorecard

Problems need no "wrong or missing" versus "incomplete" group (user, 2026-12-13). The cells are
filled from open problems, as today, and each problem goes to one cell, the first that matches:

| Order | Cell | Problems that go there |
| --- | --- | --- |
| 1 | Compliance | About a should from a Definition of Done item or the standing-rules should |
| 2 | Verification | `next: verify` or `next: later`: not shown, weakly shown, an unobserved walkthrough step, checkable only after merge |
| 3 | Completeness | Factory's "not met" problem for a should from an acceptance criterion or the plan |
| 4 | Correctness | Every other open problem, whoever it is addressed to and whether or not it is about a should |

A cell shows the worst severity among its problems and the title of the worst one, as today. Agent
decisions counts choices by severity, as today.

A reviewer who finds a requirement met in wording but not in intent disagrees with verify's pass on
that should. The should is then not met, and factory's problem for it goes to Completeness. A
requirement broad enough to be half done is a sign it should be split. Of 71 stored review
problems, 7 used the "incomplete" group, none of them red, and reviewers applied it inconsistently
(run 76 filed two display bugs under the same spec items in different groups).

On the page, Problems keeps "Unobserved or weakly checked" as a group (the problems in the
Verification cell). The other two groups become one, ordered by severity.

### Storage

Statements are rows in a `statements` table in factory's database, and that table is the source of
truth for what was said in a run. Rows are never edited. Session traces cannot be the source: the
operator's and factory's statements have no trace, ids must be assigned once because later rounds
and the page cite them, and the engine queries them (the open red problems addressed to fix).

- Each step's raw output stays on its step row as the record of what the agent returned. Factory
  writes its statement rows when the step ends in the done state. Each row names its step, so rows
  from an attempt that was retried or re-run are ignored and the latest finished attempt counts.
- The task file in Backlog stays the source for acceptance criteria and Definition of Done items. A
  should from the task is factory's copy of what the run was judged against.
- `evidence.md` is still written, rendered from the rows.
- The table takes over from `evidence_results`, which stores only pass or fail and is rewritten by
  every evidence step, and from the unused `review_findings`. Its readers are the Approve tick
  (`passedItemNumbers`) and the evidence step.
- Runs that started before the table exists have no rows. They finish and are shown by the old
  path, which stays in the code. Nothing is backfilled.

Size: the mapped runs had roughly 50 to 100 statements a round and averaged about two rounds, so
100 to 200 statements and at most 150 KB a run. Factory's judged verdict on each task item and check adds
10 to 30 rows a round (TASK-122.2), which is within that range. 1,000 runs is at most 200,000 rows and about
150 MB, read one run at a time through an index on the run. Today's database is 3.8 MB for 80
runs, next to 381 MB of evidence files. The text is stored twice while the raw step output is
kept; the existing prune can drop the raw output of old runs if that matters.

### Fix rounds and send-backs

A fix round's input is a list of statements: the open problems addressed to fix, plus whatever the
sender added. The sender is the review (automatic round), factory (failing test rerun, merge
conflict) or the operator.

An operator send-back is a set of statements the operator writes: verdicts on items on the page,
new problems, changes to shoulds and a general comment. Today's reply form produces one note with
the typed text. The fix agent gets that note and the open problems, which it does not get today.
Later widgets (a checkbox on a problem, a comment on diff lines or on a frame, an overrule button
on a choice, the requirement input) are other ways to write the same statements, so the engine
does not change for them.

## How today's output maps

| Today | Becomes |
| --- | --- |
| Verify `criteria`, `checks` | Verdicts on shoulds |
| Verify `walkthrough` rows | Verdicts on plan scenario steps, with the frame as proof |
| Verify `testRun` | A verdict on "the test command passes", with the transcript as proof and the command, exit code and failing tests as data |
| Verify `driveGuidance` | A verdict on "the repo documents how to drive the app"; not met blocks the run as today |
| Verify `decisions`, review `decisions` | Choices. Review sees verify's and replies to them, so one choice appears once |
| Review `problems` | Problems. Expected, actual and proposed fix go in the body, by prompt guidance |
| Review problem `group` | Dropped. "Unobserved or weakly checked" is `next: verify`; the other two groups merge |
| "Gaps in the verification plan" in review prose | Problems with `next: verify` |
| Review disagreeing with verify | A verdict on verify's verdict |
| "Earlier blocking findings" in review prose | Verdicts that confirm or reopen threads |
| Review `blocking` | Computed: an open red problem exists (built, TASK-122.4) |
| `checkAfterMerge` | `next: later` |
| Verify `writeUp`, review `review` prose | Removed. What only the prose said becomes notes and problems |
| Fix summary (`changed`, `left`) | Verdicts on the statements the round was given, plus notes |
| Fix input text | The list of statements described above |
| A blocked step | A problem from factory about that step, `next: operator` |
| A question from an agent to the operator, and the answer | A problem or choice with `next: operator`, and the operator's verdict |
| Factory's proof checks, base test comparison | Verdicts and problems written by factory |

## Left to prompt guidance

These have no field. A field is added only if agents are seen to leave the content out.

- The expected, actual and proposed-fix lines in a problem's body.
- What a note should cover: how the app was exercised, what the repo's guidance lacks.
- The one line of context on a choice.
- Writing one problem for a group of similar gaps (run 66 listed about 35 separately).

## Checked in the code

- **Approve ticking task items.** `passedItemNumbers` (`merge.ts`) ticks an item when a stored
  result has its kind and number, the result is exactly "pass", and the item's text still matches.
  This works if a should from the task stores kind, number and text and the effective status rule
  gives one status per should.
- **Scorecard.** `cellFor` (`evidence-page.ts`) picks Compliance by matching requirement names
  (DoD, standing rules) and the other cells from the problem's group. The Scorecard section's order
  gives the same cells without the group, with Compliance read from where the should came from.
- **Problems made from statuses.** `assess` turns a weak or failed status into a problem. These are
  the problems factory writes, with `next: verify` for a weak pass and `next: fix` for a failure.
- **`blocking`.** The engine reads it only to start an automatic fix round, and `merge.ts` only to
  word the merge message. Nothing uses it to refuse a merge.
- **Criteria edits.** The plan-approval path (`writeApprovedCriteria` in `engine.ts`) edits
  acceptance criteria only and blocks the run when the write is held. The gap table in "Operator
  changes to requirements and the task file" lists what is missing.
- **Plan output.** (Built in TASK-122.6; this is what it was before.) `verificationPlan` was one markdown string, and factory did not parse its
  Scenarios and Expected methods headings. In run 80 the plan's steps and verify's walkthrough rows
  did not line up (4 steps and 5 rows in scenario 2). For scenario steps to be shoulds with ids, the
  plan step has to return scenarios, steps and expected methods as a list. The plan already returns
  criteria changes in structured form, so this follows an existing pattern.

## Alternatives rejected

- Keep the report formats and hide the prose from the page. This leaves the duplication and the
  dropped send-backs.
- Add fields to each report format for what only the prose said (notes, earlier findings,
  unrequested changes). The user rejected this as tied to prompt wording and overlapping.
- A fixed list of expectations known before verify starts. This failed against the runs, where
  the operator added requirements mid-run and tasks had no criteria.
- A statement that replies to one of the same kind replaces it. Rejected in review, since a
  reviewer's verdict on verify's verdict would erase it.
- Session traces as the source of truth. The operator's and factory's statements have no trace,
  and ids must be assigned once.

## Not covered

- The plan's implementation text and the implement step's summary stay as they are.
- A statement addressed to factory itself ("factory owns the verification plan, so I could not
  edit it", run 66) goes to the operator for now.
- A complaint about a step's conduct ("verification shouldn't have passed without actually
  following the plan", run 72) is a problem about that step with `next: operator`. Nothing acts on it.
- Statements from one run are not visible to another run, including a parent's feature merge run
  and its subtasks' runs. This scopes statements to their run at run time. The table, with the
  step metrics, is also the data for a planned reflection step that analyzes past runs, which is
  not designed yet. It could show, for example, how often the operator overrules a verify verdict
  and which corrections recur. Ideas for it are collected in
  `_memory/knowledgeBase/requirements/reflection-ideas.md`.
- The id format and the citation syntax for a diff hunk are left to the build.

## Build order

Each step leaves the system working and can be verified with a live run.

1. **The table, filled from today's reports (built).** Factory writes statement rows from the existing
   verify and review reports and its own checks, with `next` worked out from today's fields (a
   problem's group, `checkAfterMerge`). The page is rendered from the rows and shows ids. Agents
   and prompts do not change.
2. **Later prompts list what is still open (built, TASK-122.3).** From round 2, the verify, review and fix prompts
   list the run's open problems and choices by id, plus the operator's statements. Verdicts and
   notes from earlier rounds are not passed forward. Review and verify answer earlier problems by
   id. After it, factory writes the run's full statement list to a file each round, which agents
   read on demand (TASK-122.15).
3. **Fix rounds take a list of statements (built, TASK-122.4).** The review reports `next` on each problem, and
   automatic rounds start from open red problems addressed to fix.
4. **Scorecard and Problems groups from statements.** The review stops reporting `group`.
5. **The plan step returns scenarios and methods as a list**, and scenario steps become shoulds (built, TASK-122.6).
6. **Changing statements and writing requirement changes to the task.** Its subtasks, each
   closing one gap in the table under "Operator changes to requirements and the task file":
   1. Statements should support `replaces` and withdrawal, with the author check. (Built, TASK-122.7.)
   2. Factory should edit a task's own Definition of Done items as it edits acceptance criteria.
      Project-level defaults are out of scope.
   3. Factory should keep each should's task item number current after every task write.
   4. Factory should pick up acceptance criteria and Definition of Done edits made in the task
      file during a run, at the start of the next round.
   5. The page should have a requirement input to add, change, split or withdraw a should, and
      factory should write the change to the task.
   6. A send-back should be refused with the reason when its task write is held or fails.
7. **Verify and review return statements directly.** The prose fields stop being requested, last,
   once nothing reads them.

## Build decisions (build step 1, TASK-122.1)

Decisions made while building the table, where the design left a gap.

- **Short id.** `ref` is `s` plus a per-run counter (`s1`, `s2`, ...), assigned when the row is inserted, with a unique index on run and ref. Rows are never edited or deleted, so a ref never changes or repeats. Two runs both start at `s1`.
- **Rows are written in the step's done transaction.** `RunEngine.step` takes a `record` callback that runs in the same transaction as the update to state `done`. A step is never done without its rows, a throw rolls both back, and a restart cannot write a finished step's rows again. A unique index on step and ordinal plus `addStatements` doing nothing for a step that already has rows is a second guard. Rows of failed, interrupted and superseded attempts stay in the table; `listStatements` returns only rows with no step and rows of the latest done step of a role and round.
- **Factory's own rows come from the evidence step.** They need the proof checks, the walkthrough check and the base comparison, which exist only there. Their step is the evidence step. They are the problems from `deriveProblems` (extracted from `buildProblems` with no change to the page) and a failing verdict on a task item whose claimed pass lost its proof. An entry with `checkAfterMerge` is left out of that derivation because the verify step already writes a `later` problem for it.
- **Shoulds have no step.** Factory writes them once per run, just before the first verify attempt, from the task (full item text as the title, `data` holds source and number) and its four own checks (`data.key`: merges-cleanly, tests-pass, drive-guidance, standing-rules). A run whose round already has a finished verify step when it first reaches verify (it began before the table) gets none.
- **Check verdicts reply to nothing.** The free-text `checks` list has no id to match on, and matching by name would be the heuristic this design avoids. The test rerun and drive guidance verdicts reply to their factory should by key. A verdict for a criterion the task does not have is still written, with no reply.
- **`next` precedence.** `later` when `checkAfterMerge` is set (it wins over the group), else `verify` for the group "unobserved or weakly checked", else `fix`. Factory-derived problems follow the same rule from their group.
- **Walkthrough verdicts.** One per step: `data` holds scenario and step number, status `pass` with the frame as proof or `not reported` with no proof, caption in the body, no reply.
- **Page and Approve read the rows (TASK-122.2).** For a run that has should rows, `evidence.md` is rendered from the rows and shows ids, and Approve ticks from the effective status. The prompts and the agents' output are unchanged. A run with no should rows (it began before the table) keeps `evidence_results`, the report-based page and `passedItemNumbers`.
- **Rows carry what the page needs in `data`.** Verify verdicts keep their item (`source`, `number`) or check name, the proof `method` and the `qualifier`; a walkthrough verdict keeps scenario, spec, step number, step text, caption and the not-observed text; review problems keep group, requirements, expected, actual, comments (a list), proposed fix and `checkAfterMerge`; factory problems keep the same plus `afterMerge`; choices keep requirement and context; a verify problem for a check-after-merge entry keeps which item or check. The page reads these fields. Rejected: parsing the labelled lines ("Expected: ...", "Requirements: ...") back out of `body`, which would make the page depend on the wording of every writer and lose requirements no should names.
- **Factory writes a judged verdict per task item and per check.** Its status is the stored `pass` or `fail`, it replies to the item's should (a check has no should and replies to nothing), and `data` holds the artifacts the judge accepted (relative to the round's folder), the note, `proofRejected` (`no proof`, `empty log` or null) and the accepted diff hunks. The earlier "the proof was rejected" verdict is the fail case of this verdict. For a walkthrough frame that `checkWalkthrough` dropped, factory also writes a `not reported` verdict with the scenario, step and the Not observed text, and the page shows that text. This adds one factory row per item and check each round, 10 to 30 rows, which fits the size estimate under Storage.
- **One effective status per should and round (`effective-status.ts`).** Verify's verdict on the should in the round; when verify's status is met (pass or qualified pass) and a verdict by factory or review in the same round replies to the should or to verify's verdict with a status that is not met, the status is `not met` and cites that verdict; no verify verdict gives `not reported`. Shoulds are written once, in the first round, and apply to every later round, so the function reads the run's rows of every round and filters verdicts by round. Approve ticks only an effective `pass` with the item's text unchanged, so a qualified pass is not ticked (an old run's stored result ticked it). A pass whose proof factory rejected is `not met` for Approve, while the coverage row still reads "pass, proof not accepted" as before.
- **Ids on the page.** A problem line is the dot, the bold title, the ids as inline code, then the dot separator and the requirements, so the web layout's "dot then bold" test still matches. A problem factory folded into a review problem lists every id. A decision lists the ids of both writers when both stated it. The Requirement cell of a coverage row ends with the should's id; a check, which has no should, shows its judged verdict's id. The rows-versus-reports test strips the id tokens and compares the two pages for the run 37 fixture in rounds 1 and 2.
- **Left as it was.** The collapsed narrative still shows the verify write-up and the review's markdown, which are step output and not statements (build step 7 removes them). The check-after-merge event that creates follow-up tasks is still computed from the report path. A verify problem for a check-after-merge entry and factory's problem for the same result are folded into one on the page, matched by the requirement label. A walkthrough scenario with no steps has no rows and so does not appear on a rows-based page. A frame path is shown as verify cited it, not as factory normalized it.

## Build decisions (build step 2, TASK-122.3)

- **Open and closed.** A thread is a problem or choice. It is open until the latest verdict that replies to it and carries a thread status has a closing one: `confirmed` (review, verify or factory) or `approved while open` (the operator, at Approve). `partly addressed` and `not addressed` leave it open, and the latest verdict wins, so `not addressed` on a closed thread reopens it. `openThreads` in `engine/threads.ts` takes the round the prompt is for and reads verdicts up to that round.
- **Choices are closed too.** The review answers every listed problem and every listed choice; `confirmed` on a choice means it stands. Without this a choice such as "DoD out of scope" would be listed in every later prompt. Acceptance criteria 3, 4 and 5 were amended from "problem" to "problem or choice".
- **Reopening in production is for the statements file.** Factory rejects a verdict that names an id it did not list, and a closed thread is not listed, so a review cannot reopen one until the statements file of TASK-122.15 exists. In this task reopening is a rule of `openThreads`, tested on stored rows.
- **Only a send-back to a run waiting for review is an operator statement.** It is a `note` authored `operator`, in the new round, with no step. A plan send-back stays a decision plus a plan revision, because round 1 plan feedback is stale once the plan is revised.
- **Each listed thing is answered once.** The review prompt lists open problems, choices and the operator's statements, and says to give one `threadVerdicts` entry per id and not to restate a listed item. A verdict on an id factory did not list is logged and dropped; the valid ones are kept, as the design says. The earlier review's markdown is no longer pasted into the prompt and `RunEngine.previousReview` is gone. The review's `review` text now holds only the round's new problems.
- **Verify and fix.** Verify reads the same section and is told not to restate it. The fix prompt lists the open problems addressed to fix under "Open problems to fix" and the rest under "Also open"; for a send-back it leaves out the current round's operator statement, which is already under the comment heading. The fix agent's own "addressed or declined" verdicts are not part of this step.
- **Problems factory and verify write themselves.** The evidence step's derived problems and verify's check-after-merge problems are produced again every round. `reconcileOwnProblems` drops a new row whose identity (title plus the requirements, check or task item in its `data`, never the wording of the body) matches an open earlier problem of the same author role, so it is not listed twice, and writes a factory `confirmed` verdict for an open earlier one the round no longer produces.
- **Page.** Open earlier problems and choices are appended to the round's own after the merge of review and factory problems, sorted by group and severity, count in the scorecard and Agent decisions, and show "(raised in round N)" after the id. A problem the reviewer raises again in a later round is the reviewer's own row and shows separately; the page does not match by wording.
- **Approve.** Approve writes one operator verdict `approved while open` per open thread, in the transaction of the `approve` decision. A merge refusal that returns the run to awaiting-human keeps those threads closed.
- **Rejected alternatives.** Matching problems by wording (fragile, and the design avoids it). Listing only problems (leaves choices open forever). Rejecting no ids (an agent could close a thread factory never listed).

## Build decisions (build step 3, TASK-122.4)

- **The review's `next`.** Each review problem has a required `next`: fix, verify, operator, later or nobody. `nobody` is stored as no `next`, which `STATEMENT_NEXT` has no value for. `checkAfterMerge` still wins and gives `later`, and the row's severity is stored as yellow then, so a problem for after merge never counts as an open red problem. The prompt names each value and uses a criterion only the operator can close (the operator must confirm the wording in the task, or a check on the operator's own machine) as the operator example. `group` stays until build step 4.
- **`blocking` is gone from the review's schema.** `storedReviewReportSchema` (the pattern of `storedVerifyReportSchema`) reads reports saved before this change: `next` and `blocking` are optional. `reviewRows` falls back to `nextFor(group, checkAfterMerge)` for a problem with no `next`. A stored review that has a `blocking` flag is the marker of the old shape: it keeps the old behavior (a round from the flag, with the review text as the comment) and `reviewBlocks` returns the flag.
- **"Blocks merging" is computed** (`RunEngine.reviewBlocks`): an open red problem that the review raised exists in the run's statements through the round, whoever it is addressed to. Problems factory and verify write themselves are not counted and do not start rounds, because the evidence step reconciles them only after the review, so one from an earlier round can be stale; the operator's "approved while open" verdict closes a problem for the round decision and the review notes (a run sent back after a refused merge does not start rounds for it), but the merge message ignores it, so it still says the review blocked merging after Approve. Problems factory and verify write do not count even when this round's verify fails a criterion: the page shows them, and the notes line speaks for the review only. A send-back lists the same set of problems as an automatic round. The task notes line, the evidence step's review standing, the page's standing line and the merge message all use it. The review step appends its notes line after the step's rows commit, because the rows decide the wording. The standing line for zero rounds says either automatic rounds are off or no open red problem is addressed to fix, since both now give zero rounds.
- **Automatic rounds start from rows.** A round starts only when an open red problem has `next: fix` and automatic rounds remain. Its input lists every open problem with `next: fix`, whatever its severity, so the fix agent sees the yellow ones that go with the red one. A red problem addressed to the operator, verify or later starts nothing and the run goes on to evidence and awaiting-human.
- **Round input.** The round-start event stores `{source, statements: [refs], comment?}`. Events stored before this change hold `{source, text}`; `fixInputParts` reads both, and `fixSourcesByRound`, `currentRoundStart` and the automatic-round count read only `source`. `startRound` takes `statementIds`, `own` (statements written inside the same transaction at the new round, with no step, and appended to the stored list) and `comment`, and refuses a round with none of them (`missing-fix-input`).
- **Verify and conflict rounds** write their text as a factory `note` with `next: fix`, titled for the source, with `data.source`. A note and not a problem, because a problem would stay open for ever, appear in later prompts and count as an open red problem.
- **Send-back.** The round lists the open problems with `next: fix` by id and carries the typed text as the comment. The operator's note statement is written as before, and the fix prompt leaves the current round's operator statement out of its threads section because the comment shows it.
- **Fix prompt.** `buildFixPrompt` resolves the refs and gives each statement in full (title, kind, round, severity, next, whole body, with no `THREAD_BODY_MAX_CHARS` cut), then the comment. Listed statements are left out of the open-threads section. The `fixFromReview` audience is gone, because the review markdown is no longer pasted.
- **Fix verdicts.** `THREAD_STATUS` gains `addressed` and `declined`, neither in `CLOSING_THREAD_STATUSES`, so addressed does not close a problem; the next review decides. The fix summary gains `verdicts` (default empty, so stored summaries parse). `recordFixStatements` writes one verdict row per valid id, authored `fix:<model>`; an id the round did not list, and a decline with no reason, are logged and dropped, and a missing verdict is logged and leaves the thread open. The thread lines in later prompts show the latest fix reply ("fix agent: declined, <reason>").
- **Page.** Problems with `next: operator` form a first group, "Waiting for the operator", sorted by severity; the other groups leave them out and the scorecard still counts them. A page with none renders as before.
- **Rejected alternatives.** Having factory write a problem row for a failing test rerun or a conflict (it would stay open and count as red). Keeping `blocking` as the trigger and adding `next` beside it (two flags that can disagree, which is what started two useless rounds in run 71). A separate `fix` kind for the round's input (the five kinds follow what the reader does with a statement, and a note already fits). Detecting a legacy review by the lack of rows (a clean new review writes no rows).

## Build decisions (build step 5, TASK-122.6)

- **Plan output.** The plan step returns `scenarios` (name, one-line spec, steps; names unique) and
  `expectedMethods` (ac or dod, number, observed, test or read) next to the `verificationPlan` markdown,
  which no longer repeats them. The stored form defaults both to empty lists, so a plan stored earlier still
  parses. `verificationPlanMarkdown` renders the lists back as `### Scenarios` and `### Expected methods`
  for the task's plan text, the verify, review and implement prompts and the plan revision prompt.
- **Step shoulds.** `approvePlan` writes one should per scenario step, in plan order, in its transaction.
  The data holds scenario, spec, step, text and `planStepId`. The `planStepId` guards against writing twice
  and against mixing plan versions: `planStepShoulds` returns the rows of the newest plan step only. A plan
  with no scenarios writes none and its run keeps the report's walkthrough.
- **`hasShoulds` ignores step shoulds.** It still means "the run has its task shoulds". Otherwise the first
  verify would skip writing them and the evidence step would pick the rows page too early.
- **`stepVerdicts` beside `walkthrough`.** Verify answers by id in a new `stepVerdicts` list (should id, frame
  and caption or `notObserved`) when the prompt lists step ids. `walkthrough` stays for runs whose plan has no
  step shoulds, so old reports and old runs still parse. Reusing `walkthrough` was rejected because its
  scenario and step names are free text that a model can change.
- **A missing verdict.** `walkthroughFromStepVerdicts` returns the plan's steps in plan order; a step with no
  verdict gets the text `NOT_REPORTED_STEP_TEXT` as its Not observed line, and `verifyRows` writes a
  `not reported` verdict row for it replying to its should, so effective status and the page agree. A verdict
  naming an unknown id is dropped and logged; the first of two verdicts for one id wins.
- **Method comparison.** `METHOD_STRENGTH` (observed 3, test 2, read 1, none 0) orders the methods. When a
  pass uses a method weaker than the one the plan expected for that requirement, `assess` returns a weak
  result ("pass, read (plan: observed)"): a yellow Coverage row and a yellow problem under Unobserved or
  weakly checked. A plan that names no method for an item, or a method as strong or stronger, changes nothing.

## Build decisions (build step 6.1, TASK-122.7)

The rules in "Changing a statement" are built in core only. There is no operator input yet (subtasks 6.5 and later), so the operator's path is a pure check over rows that tests exercise with operator-authored rows.

- **Who may carry `replaces`.** Only a should, problem or choice row. A verdict or note with `replaces` is refused, and a row that names one of its own `replyTo` refs in `replaces` is refused, so a reply never replaces what it answers. Every ref must exist in the run, be of the row's kind and, for the review, be one factory listed for it. A should is replaced only by the operator. A problem or choice is replaced by the operator or by a row whose author role (`statementRole`, so `review:modelA` and `review:modelB` match) is the old row's role. `checkStatementRows` in `engine/statements.ts` does this.
- **A refused row is dropped whole.** The step's other statements are stored and the engine logs "run N review: statement 'title' not stored: reason".
- **Replacing an already replaced statement is allowed.** A split needs several new statements to replace the same old one. Rejected: refusing it, which would make a split impossible.
- **Withdrawal.** A verdict with status `withdrawn` replies to the statement it withdraws. The author's role or the operator may withdraw a problem or choice, and only the operator a should (`checkWithdrawals`). The review may give `withdrawn` in `threadVerdicts` for its own listed problem or choice. A withdrawn thread stays closed whatever verdict follows. Rejected: letting `confirmed` and `withdrawn` both be latest-wins, because a withdrawal is the author taking the statement back, and a later "not addressed" from another step should not undo it.
- **Reading the chain.** `engine/replacements.ts` is pure and reads the rows, which are never edited: `replacementIndex`, `latestRefs` (forward, several for a split), `earliestRefs` (backward, several for a merge), `resolveAbout`, `isClosedByChange` and `statementHistory`. `openThreads` drops a problem or choice that a replacement written up to the round names, and returns each row's `about` resolved to the live statements. `shouldRefsOf` leaves out a replaced or withdrawn should, so a row written about "AC 3" points at the live one.
- **Next-round rule.** `effectiveStatuses` leaves a replaced or withdrawn should out from the round after the change. In the round of the change the old should reads `replaced` (with the refs that replaced it) or `withdrawn`, and a should written in that round with `replaces` reads `not yet judged`, whatever verify said. A later round judges it as usual. `passedItemNumbersFromStatements` is unchanged, because none of these statuses is `pass`. The page adds a coverage row for a replaced or withdrawn should that has no result row of its own (`shouldChanges` on the page input).
- **Review output.** Only the review agent returns `replaces`, as an optional list on a problem and on a decision, so a stored report without it still parses. Verify's report is unchanged. `threadVerdicts` has no `replaces` field.
- **Data for the statements inspector (TASK-122.16).** `statementHistory` returns, for each should, problem and choice, its own ref, the refs standing in for it now, the refs it replaced, the original refs at the start of its chain, the kind of change, the round the change was written in and the round it takes effect (the change round for a problem or choice, the next round for a should). Given a `throughRound` it shows what a prompt of that round saw. It is exported from core; the inspector only has to render it.
- **Open point.** For an operator send-back, the new round's statements and verify's verdicts share a round, so "counts from the next round" means the round after the one the statement was written in. If the operator's change is to take effect for the verify run of the same round, the writer has to run before verify and the rule has to change to the same round.
- **Page history.** A problem or choice that replaces earlier ones shows "(replaces `sA`, `sB`)" after its ids, and a replaced should shows a coverage row "Replaced by sN". The replaced problem itself is not shown; the full chain, in both directions, is `statementHistory` for TASK-122.16.
- **Nothing judges a should in the round it changes.** The evidence step leaves out the problems it would derive from verify's status for a should that round shows as replaced, withdrawn or not yet judged (`factoryRows` takes those refs).
- **A refused replacement leaves the listed thread open.** The review's "gave no verdict" log counts only stored verdicts and stored replacing rows, so a thread whose replacement was refused is named in it.

## Open points

1. The verdict status words on problems and choices are a first guess the user accepted as a
   starting point (2026-12-13); the build may adjust them.
2. A gap the reviewer finds in the verification plan starts as a problem with `next: verify`. The
   operator can promote it with the requirement input of build step 6.
3. Build step 6 has to find out first whether the watcher's stored raw task is enough to compare
   criteria between rounds.
4. The statements file is the cheapest way to give agents earlier context on demand. Watch the
   runs for steps that read it without need, or read far more of it than they use. If that costs
   many tool calls and tokens, replace it with a targeted lookup or search, such as a `factory
   statements` command, which is more work to build (user, 2026-12-13). Factory does not track
   the reads itself. They can be counted later from the session transcripts, and the question is
   listed in `reflection-ideas.md`.

## Read-only inspector preview

TASK-122.16 uses the selected run and its short statement ID together. Show every stored record, including excluded attempts, and derive the current state only from the rows Evidence uses. The history, effective requirement verdict and latest thread verdict reuse the core rules. TASK-133 owns future dispatch-time capture and search. Current state cannot tell us what a past attempt received.
