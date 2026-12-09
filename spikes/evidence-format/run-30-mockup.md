# TASK-76: Implement prompt: leave the live demo to verify, use subagents for side work

Run 30 · factory · branch `factory/TASK-76-r1` · 1 commit · 5 files, +37 / -2

> Mockup of the proposed evidence format, filled from run 30's real evidence, diff, plan and
> task. The change is prompt text only, so the "users" in the walkthrough are the agents that
> receive the prompts and the operator who checks a later run. The current page marks 5 items
> failed. Under the proposed rules one of them stays a problem (AC 4: check the next real
> implement step), three pass on a diff hunk or a factory capture, and DoD 1 (architecture
> review) passes the citation rule but has a different real problem. Nothing below is invented;
> frames the run never captured say so.

| Correctness | Completeness | Verification | Compliance | Agent decisions |
| --- | --- | --- | --- | --- |
| 🟢 no bugs; both prompts carry both lines | 🟡 next-run check not done; verify-factory skill still says to demo core changes | 🟡 no agent seen following the new lines | 🟡 architecture doc lists implement prompt parts, not updated | 🟡 1 · 🟢 4 |

## Problems

Proposed fixes have not been made. Adopt them in a send-back, or leave them.

### Wrong or missing

🟡 **No one has checked an implement step that ran with the new prompt** · AC 4: checked on the next real implement step

- Expected: a later implement transcript that shows subagent use and no live demo, and its turn count in the task notes.
- Actual: not done. The run could not do it, because the next implement step runs after the merge.
- Comments: run 30's own implement step is not evidence either way. The daemon that ran it reports `factory de8dca1-dirty`, and `prompt.ts` at `de8dca1` contains neither new constant, so that step got the old prompt. Its note "I skipped the live demo on purpose, as the new instruction says" refers to the text it was writing. The task was later merged and marked Done with AC 4 unchecked, and no other backlog task mentions TASK-76.
- Proposed fix: keep TASK-76 open, or open a follow-up, and read the transcript of the first implement step after the merge (runs 31 to 41 exist under `~/.factory/runs`).

### Incomplete

🟡 **The architecture doc still lists the implement prompt without the new lines, and the recorded reason says it describes no prompt wording** · DoD 1: review systemArchitecture.md and repoStructure.md

- Expected: update the files, or record a correct reason for leaving them.
- Actual: the notes say "systemArchitecture.md and repoStructure.md need no change, because only prompt text changed". At the base commit, `systemArchitecture.md:544-556` lists what the implement prompt contains (task-ownership line, commit at checkpoints, verification plan guidance, evidence folder, structured summary), and `:672` says "The step prompt also tells the agent to ask rather than guess".
- Comments: that list also leaves out the earlier no-background instruction, so it was incomplete before this run. The current page failed DoD 1 only for citing no file; under the new rules the notes are the record, and the problem is that the reason is wrong.
- Proposed fix: add one clause to the implement entry in `systemArchitecture.md` naming both instructions (and the no-background one), or accept the gap and correct the reason.

🟡 **The verify-factory skill still tells every session to use it for core and daemon changes** · AC 1: leave live demos to the verify step

- Expected: implement agents leave live demos to verify unless a criterion needs one while coding.
- Actual: the prompt says so. The repo's skill description, which agents working in this repo can load, says at `.claude/skills/verify-factory/SKILL.md:3`: "Use it to prove a change to packages/daemon, packages/core or packages/web works in the real app, or when a task asks for a live demonstration." The run did not touch it.
- Comments: the wording of AC 1 is met. Whether agents follow the prompt or the skill is what AC 4 (check the next real implement step) would show.
- Proposed fix: add to the skill description that the implement step leaves live demos to verify.

### Unobserved or weakly checked

🟢 **No one looked at the prompt as the agent receives it** · verification plan: rendered prompt excerpt

- Expected: `rendered-prompts.txt`, "a rendered prompt excerpt" (saved plan, AC1 line).
- Actual: dropped; the plan marks it as a change, saying the containment tests cover the same ground.
- Comments: the tests show the lines are present, not where they sit or how they read next to the evidence instruction (see Decisions).
- Proposed fix: none needed for this run; the diff hunk shows the order.

🟢 **No test checks that the resume note stays last in the implement prompt** · plan edge case: resume note stays last

- Expected: a test for both prompts.
- Actual: `fix.test.ts:46` "appends the interrupted note" asserts the fix prompt `endsWith("\n\nNOTE")`. No test calls `buildImplementPrompt` with a resume note; `prompt.ts:94` still pushes it last. The review said neither prompt was tested; the fix prompt is.
- Proposed fix: add the same one-line assertion for `buildImplementPrompt`.

🟢 **The typecheck log cannot tell a clean run from no run** · check: typecheck

- Actual: `typecheck.log` is 0 bytes with no exit code. The implementer's notes say "`tsc --noEmit` on packages/core printed no errors"; verify did not rerun it.
- Proposed fix: factory appends the exit code to saved logs, as it does for prepare logs.

## Decisions the agent made

These are in the change as built. Overrule any you disagree with.

- 🟡 **The Factory-specific example goes into the prompt for every project** · AC 1: leave live demos to verify. The AC's "for example a scratch factoryd through the verify-factory skill" was copied into the prompt text, and `prompt.test.ts:162` pins `"verify-factory"`. Factory sends this prompt to every project it manages, where factoryd and that skill may not exist.
- 🟢 **The exception covers only acceptance criteria** · AC 1: leave live demos to verify. The AC says "unless a criterion can only be checked that way"; the prompt says "unless an acceptance criterion can only be checked that way", which leaves out Definition of Done items.
- 🟢 **The new line repeats the evidence instruction** · AC 1: leave live demos to verify. "Run the project's checks (tests, lint, type check) and save their output as evidence" sits a few lines above `evidenceInstruction`, which says "Save the output of the checks you run (tests, lint, type check, ...)".
- 🟢 **Merge-conflict and human send-back rounds get both lines too** · AC 1 and AC 2: implement and fix prompts. `buildFixPrompt` has one call site (`engine.ts:943`) and serves the review, human and conflict sources.
- 🟢 **Both lines go after the no-background instruction and before the verification plan guidance** (`prompt.ts:84-85`, `fix.ts:67-68`). Not asked for.

---

## Walkthrough

Run 30's plan listed tests and three edge cases, no scenarios. For a prompt change the user is
the agent that receives the prompt, so a frame is either the prompt text as that agent sees it,
or a session transcript showing what the agent then did. The operator is a second user: they
look at a later run to see whether the change worked. The scenarios below are the ones the plan
should have listed. The verify-factory skill drives the web app, CLI and API, none of which show
a prompt, so it could not have captured these frames.

### Scenario A: An implement agent starts a new task

*Spec:* the agent runs checks and saves their output, leaves live demos to verify, and hands broad searches to subagents.

| Step | Frame |
| --- | --- |
| 1. Factory builds the implement prompt | **Not observed** as rendered (`rendered-prompts.txt` was dropped). Real text, from the diff, of the two lines the agent receives after the no-background line (`prompt.ts:57-62`): |
| | "Run the project's checks (tests, lint, type check) and save their output as evidence. Leave live demonstrations of the app (for example a scratch factoryd through the verify-factory skill) to the verify step, unless an acceptance criterion can only be checked that way while you are coding." |
| | "Delegate broad code searches and other self-contained side work to subagents, and keep the main session for planning, editing and committing." |
| 2. The agent searches the code | **Not observed.** Needed: a transcript from a post-merge implement step showing subagent calls for searches. |
| 3. The agent checks its work | **Not observed.** Needed: the same transcript showing saved check logs and no scratch factoryd. |
| 4. The step finishes inside the turn limit | **Not observed.** Needed: the step's turn count, compared with the 78 to 80 turns the task description cites for TASK-73, TASK-72.2, TASK-72.1 and TASK-71.1. |

### Scenario B: A send-back starts a fix round

*Spec:* the fix agent gets the same two lines.

| Step | Frame |
| --- | --- |
| 1. Factory builds the fix prompt | **Not observed** as rendered. `fix.ts:67-68` adds both constants after `NO_BACKGROUND_INSTRUCTION`; `fix.test.ts:21-22` asserts `expect(prompt).toContain(LEAVE_LIVE_DEMO_INSTRUCTION)` and `toContain(USE_SUBAGENTS_INSTRUCTION)`. |
| 2. The fix agent works | **Not observed.** Needed: a fix-round transcript. |

### Scenario C: The verify agent starts

*Spec:* verify does not get either line, since live demos are its job (plan edge case).

| Step | Frame |
| --- | --- |
| 1. Factory builds the verify prompt | **Not observed** as rendered. `prompt.test.ts` asserts `expect(buildVerifyPrompt(input())).not.toContain(LEAVE_LIVE_DEMO_INSTRUCTION)` and the same for `USE_SUBAGENTS_INSTRUCTION`; 28 of 28 pass in `narrow-verify.log`. |

### Scenario D: An implement agent in another project gets the prompt

*Spec:* the example should make sense in a repo with no factoryd. Raised by review, not in the plan.

| Step | Frame |
| --- | --- |
| 1. Factory builds the implement prompt for a project such as vsagent | **Not observed.** Needed: the rendered prompt for a non-factory project. The text would name "a scratch factoryd through the verify-factory skill" (Scenario A, step 1), since the constant has no per-project part. |

### Scenario E: The operator checks whether the change worked

*Spec:* the operator finds the turn count and the agent's behavior for the next implement step.

| Step | Frame |
| --- | --- |
| 1. Operator opens the next run's page | **Not observed.** Needed: the step table with a turn count. Run 30's own table shows state, duration and cost, with no turns column. |
| 2. Operator reads the task notes | **Not observed.** Needed: the turn count line AC 4 (check the next real implement step) asks for. TASK-76's notes have none. |

---

## Coverage

Method: **observed** = watched in the real app · **test** = automated test, assertion cited ·
**read** = code or diff read · **none** = not checked.

| Requirement | Status | Method | Proof | Review |
| --- | --- | --- | --- | --- |
| AC 1: prompts say to save check output and leave live demos to verify | 🟢 pass | test + read | `prompt.ts:57-58` hunk (Walkthrough, Scenario A); `prompt.test.ts:159` `toContain(LEAVE_LIVE_DEMO_INSTRUCTION)`; `fix.test.ts:21` | checked; Factory example goes to every project |
| AC 2: prompts say to delegate side work to subagents | 🟢 pass | test + read | `prompt.ts:61-62` hunk; `prompt.test.ts:168` `toContain(USE_SUBAGENTS_INSTRUCTION)`; `fix.test.ts:22` | checked |
| AC 3: prompt tests assert both lines | 🟢 pass | test | `narrow-verify.log`: "Tests 28 passed (28)" | checked |
| AC 4: next real implement step checked, turn count in notes | 🟡 not met | none | no later transcript; no turn count in notes | stays open |
| DoD 1: architecture and repo structure review | 🟡 reason recorded, but wrong | read | notes: "need no change, because only prompt text changed"; `systemArchitecture.md:544-556` lists implement prompt parts | met by reasoning (did not spot the list) |
| DoD 2: design doc reconciled | 🟢 pass | read | `factory-design.md:539` hunk: "Implement and fix prompts also tell the agent to leave live app demonstrations to the verify step ... (TASK-76)"; noted in the task notes | checked |
| DoD 3: narrow tests and full run pass, summary in notes | 🟢 pass | test | `full-tests-rerun.log`: core "661 passed \| 3 skipped (664)", daemon "206 passed (206)", web "228 passed (228)"; notes carry the counts | checked |
| Description: implement steps stay under the turn limit | 🟡 not reported | none | no AC sets a target; AC 4 records a count only | not checked |
| Plan edge case: resume note stays last | 🟢 pass for fix, read only for implement | test + read | `fix.test.ts:46` "appends the interrupted note"; `prompt.ts:94` | said untested in both |
| Plan edge case: verify prompt gets neither line | 🟢 pass | test | `prompt.test.ts:160` and `:169` `not.toContain` | checked |
| Plan edge case: existing prompt tests still pass | 🟢 pass | test | `narrow-verify.log` 28 of 28 | checked |
| Full test rerun `pnpm -r test` | 🟢 pass, exit 0 | test | `full-tests-rerun.log`; no failures, so no base comparison needed | |
| Typecheck | 🟢 pass, weak | test | `typecheck.log` empty, no exit code | |
| Worktree unchanged | 🟢 pass | read | `factory/git-status.txt` is empty | |
| Working agreements (CLAUDE.md; no AGENTS.md) | 🟢 pass | read | diff: both strings are named constants with doc comments; no task files or backlog commands touched | no rule broken |

<details>
<summary>Verifier and reviewer narrative, steps and cost, files</summary>

(The current evidence.md's verify write-up, review, factory captures and file list go here,
collapsed.)

| Step | Duration | Cost |
| --- | --- | --- |
| claim | 0.3 s | - |
| worktree | 0.8 s | - |
| prepare | 4.1 s | - |
| implement | 135.5 s | $0.2396 |
| sync | 0.0 s | - |
| verify | 197.7 s | $0.1892 |
| review | 32.5 s | $0.2478 |

Files: `_memory/knowledgeBase/designs/factory-design.md` (+1), `packages/core/src/engine/fix.test.ts`
(+3 / -1), `packages/core/src/engine/fix.ts` (+3 / -1), `packages/core/src/engine/prompt.test.ts`
(+20), `packages/core/src/engine/prompt.ts` (+10).

</details>
