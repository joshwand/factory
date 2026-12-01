---
id: TASK-33
title: Agents can ask the operator a question
status: Pending Review
assignee:
  - '@claude'
created_date: '2026-11-29T02:31:53Z'
updated_date: '2026-12-01T08:29:17Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-26
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
An unattended agent that hits a material decision, an unexpected scope change or a missing precondition currently has two bad options: guess, or narrow the task to what it can finish. The user wants any agent step to be able to stop and ask instead (design section 6, operator questions). Kept deliberately small: no new workflow state or view; the run waits like any run awaiting the human.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every agent step has a factory-provided MCP tool that records a question and tells the agent to end its turn
- [ ] #2 After that turn the step ends, the run waits in awaiting-human, and the question is stored on the run and added as a task comment
- [ ] #3 A reply resumes the same session with the reply as the next prompt (CLI command for now; the web app uses the same path later)
- [ ] #4 Step prompts tell agents to ask rather than guess, narrow scope or substitute an easier task
- [ ] #5 Demonstrated once live: a session asks, the reply resumes it, and the run continues
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Approach

1. Core, runner side (packages/core/src/question/ or engine/): an in-process MCP server built per agent step with createSdkMcpServer, server name `factory`, one tool `ask_operator({question})`. The handler records the question in a per-step collector and answers: "Question recorded for the operator. End your turn now without further work; their reply will be your next message. If a structured summary is required, give it with `left` saying you are waiting on the operator." The engine passes it through SessionRunInput.mcpServers, so every agent step gets it through one helper (only implement exists today; later steps call the same helper).
2. Store: migration 3 adds a `questions` table (id, run_id, step_id, question, asked_at, reply, replied_at). Store methods: addQuestion, answerQuestion, listQuestions(runId), openQuestion(runId). Run API (`/api/runs/:id`) includes the run's questions so the web app can show them later.
3. Engine: after an agent session, if the collector holds a question (whatever the structured output or result says, unless a limit or abort ended it), the step ends in a new step state `asked`, the question is stored, the task gets a comment (`executor: factory / run: N / question: ...`, author factory), the task stays in its active status and the run goes to `awaiting-human`. No notes summary for an asked step.
4. Reply: `POST /api/runs/:id/reply {text}` on factoryd (the same path the web app will use). It refuses unless the run is awaiting-human with an open question; stores the reply, comments it on the task, sets the run state back to `implement` (resumable, so a restart also picks it up) and kicks the engine. CLI: `factory reply <run-id> <text>` reads port and token from factoryd.json and posts with the bearer token and a matching Origin.
5. Engine resume: when the last implement step is `asked` and its question has a reply, a new implement step resumes that session id with the reply as the prompt (prefixed "The operator replied to your question:"), with the same output schema, hooks, MCP server and remaining budget. The interrupted-attempt cap counts only interrupted steps since the last asked step. An interrupted step after a reply resumes with the interrupted note plus the reply again.
6. Prompts: implement prompt gains one instruction: when you hit a material decision, an unexpected scope change or a missing precondition, call ask_operator and end your turn rather than guess, narrow the task or substitute an easier one. The constant lives next to the other prompt instructions so later step prompts reuse it.

## Verification plan

- AC1 (tool on every agent step): unit test that the engine passes a `factory` MCP server with `ask_operator` to the runner for implement; unit test of the tool handler recording the question and returning the end-turn text. Artifact: test names and output.
- AC2 (step ends, run waits, question stored and commented): engine test with a fake runner that calls the tool handler: step state `asked`, run `awaiting-human`, questions row, task comment text, task status unchanged (not review), no notes appended. Artifact: test output.
- AC3 (reply resumes the same session): HTTP route tests (200 path, 409 when no open question or wrong state, 400 empty text, auth); engine test that a replied run resumes with resumeSessionId = asked step's session and prompt containing the reply; CLI test or live run of `factory reply`. Artifact: test output plus live CLI output.
- AC4 (prompt guidance): prompt test asserting the instruction is present. Artifact: test output and the prompt text quoted in notes.
- AC5 (live demo): scratch project registered in factoryd with a task written so the agent must ask (for example a task naming a missing precondition). Show: transcript excerpt of the tool call, state.db rows (step asked, run awaiting-human, question), the task comment, `factory reply` output, the resumed step using the same session id, and the run reaching awaiting-human with task in review. Artifacts saved in _memory/knowledgeBase/evidence/TASK-33/.
- DoD1/DoD2: diff of systemArchitecture.md, repoStructure.md and the design doc (operator questions bullet, step state `asked`, reply route).
- DoD3: narrow tests per package during work, then `pnpm -r test` once; summary line in notes.

## Edge cases

- Structured output set on the step: the SDK may push the agent to emit the summary after asking; the question still wins. Check in the live demo.
- Agent asks and keeps working anyway: question still wins, run waits.
- Several ask_operator calls in one turn: all stored, all in one comment.
- A limit, error or abort in the same session: the existing blocked/interrupted path wins; the question is kept on the run for the record.
- Reply to a run not waiting, unknown run, empty text, a second reply: refused with a clear error.
- factoryd restart between reply and pickup: run state is resumable, so it continues.
- Budget already spent at reply time: run blocks with the budget reason.

## Nearby features to re-check

Interrupted-implement resume and its attempt cap, the guard hook and backlog check after a resumed session, the board's Needs you strip (awaiting-human run shows), run API shape for the web app tests.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## How to review

- Branch `task-33`, 9 commits on top of main e9d6276, nothing merged into main. First round: 6497c9d (core), deb3ebe (daemon), 483a742 (fixes from the first independent review), 4d18f76 (docs). After the send-back: ec2456d (tool loaded up front), 74ba6ce (Questions section on the task page), e5fdccc, be7f58f, b372e74 (fixes from the second independent review).
- Diff: `git diff main...task-33`. A built worktree of the branch is at /tmp/factory-task33.
- To try it: run a factoryd built from the branch, give it a task whose wording only you can decide, open the task page when the run waits, and answer with the command the page shows. The full demo record is in [live-demo.md](../../_memory/knowledgeBase/evidence/TASK-33/live-demo.md).

## Response to review (send-back of 2026-11-30)

1. Show the question on the task page (your 1b): done. A Questions section sits right after the Run section. A waiting question shows "Waiting for your reply", the command `factory reply <run id> -`, a Copy button and the hint "Run it, type your answer, then press Ctrl-D." An answered one shows the reply and its time. The page updates without a reload when the reply arrives.
   ![Waiting question](../../_memory/knowledgeBase/evidence/TASK-33/q-waiting-section.png)
   ![Answered question](../../_memory/knowledgeBase/evidence/TASK-33/q-answered.png)
2. Load the tool up front (your 2b): done with the Agent SDK's `alwaysLoad` option on the `factory` server. In the live run the agent's first tool call was `ask_operator`, with no ToolSearch before it.
3. File the setup problem (your 3a): filed as TASK-44.
4. A second independent review (Claude Opus) of the round-2 changes found 4 small issues, all fixed:
   - The page first showed `factory reply <id> "<your answer>"`. Inside double quotes the shell expands `$VAR`, backticks and `!`, so an answer mentioning `$PATH` would have sent your real PATH. The page now shows the standard-input form (`factory reply <id> -`).
   - Right after switching runs, the command could name the new run next to the old run's questions for one frame. The section now renders only when the loaded run is the shown run.
   - The page decided "waiting" from run state while the engine accepts a reply only for the latest asked implement step. Each question in the run API now has `open`, computed by the same core function (`replyableQuestions`) that `reply()` uses.
   - Right after asking, the page could briefly say "Not answered (run implement)" because the task comment was written before the run moved to awaiting-human. The run now moves first.

## What changed for you

- An agent that hits a decision the task does not settle asks instead of guessing. The run stops in awaiting-human (listed in the board's Needs you strip), the task stays In Progress with a `question: ...` comment, and the task page shows the question with the reply command.
- You answer with `factory reply <run-id> -` and type the answer (or `factory reply <run-id> <text>`). factoryd stores the reply, comments it on the task and resumes the same Claude session with "The operator replied to your question:" plus your text. The run then carries on to Pending Review.
- A reply to a run that is not waiting, or a second reply, is refused (`run 2 has no open question`).

## Changes nobody asked for

- Database migration 3 (`questions` table).
- The HTTP router accepts POST routes; `POST /api/runs/:id/reply` is factoryd's first write route.
- The engine's `kick()` no longer drops a wake-up that arrives while a drain is finishing; this also affects the watcher's kicks.
- During shutdown, replies are refused with `stopping` (HTTP 503).
- The test fake runner records session ids the way the real runner does.
- `questions` (with `open`) on the run API response and its web type.

## Evidence per criterion

| Item | Result | How it was shown | Artifact |
|---|---|---|---|
| AC1 Every agent step has a factory-provided MCP tool that records a question and tells the agent to end its turn | shown | Engine passes the `factory` server (always loaded) to the runner; tool handler test; live transcript shows the tool call and its "End your turn now" result | engine.test.ts; live-demo.md |
| AC2 After that turn the step ends, the run waits in awaiting-human, the question is stored on the run and added as a task comment | shown | Engine tests (asked step, rows, comment after awaiting-human, status unchanged, no notes); live: step `asked`, run awaiting-human, question row, comment, In Progress, page shows it | live-demo.md; [q-waiting.png](../../_memory/knowledgeBase/evidence/TASK-33/q-waiting.png) |
| AC3 A reply resumes the same session with the reply as the next prompt (CLI command) | shown | Four live runs: `factory reply` exit 0, resumed step has the asked step's session id, reply is a user message in the same transcript; route and CLI tests | live-demo.md; [q-answered.png](../../_memory/knowledgeBase/evidence/TASK-33/q-answered.png); reply-routes.test.ts, reply.test.ts |
| AC4 Step prompts tell agents to ask rather than guess, narrow scope or substitute an easier task | shown | `ASK_OPERATOR_INSTRUCTION` in the implement prompt, prompt test | prompt.ts, engine.test.ts |
| AC5 Demonstrated once live | shown | Runs 1 to 4 on a scratch repo with Haiku, the last on the final build: ask, reply through standard input, resume, Pending Review with the operator's wording committed | live-demo.md |
| DoD1 systemArchitecture.md and repoStructure.md reviewed | shown | Store, runner, engine, HTTP API, CLI, web task page bullets and a live-behaviour note; repoStructure lists operator-question.ts and reply.ts | commits 4d18f76, ec2456d, 74ba6ce, b372e74 |
| DoD2 Design doc reconciled | shown | Section 6 "Operator questions" describes the asked state, the active task status, one reply for several questions, the reply route, `factory reply` and the task page display | commits 4d18f76, 74ba6ce |
| DoD3 Narrow tests pass, full `pnpm -r test` passes | shown | Full run on task-33 at b372e74: web `Tests 124 passed (124)`; core `Tests 194 passed / 2 skipped (196)`; daemon `Tests 106 passed (106)` | terminal output |

## Deviations, judgment calls and open questions

1. The reply goes through an HTTP route on factoryd that the CLI calls, so the web app can use the same route later (TASK-20).
2. One reply answers every question the agent asked in that turn.
3. If the agent asks and the SDK then gives up on the structured summary, the step still counts as asked. A real limit (turns, budget, time) after asking blocks the run, and the blocked comment lists the unanswered questions; those cannot be answered.
4. Only the implement step exists today, so "every agent step" is met by one shared helper (`runAgentStep`) that the verify, review and fix steps will call. The Codex reviewer (TASK-35) will need its own way to offer the tool.
5. The page shows the run number from the task's point of view ("Run #1") while the reply command uses factory's global run id (4). The command is correct, but the two numbers differ. Should the CLI accept project and task instead, or should the page show the global id next to the run number?
6. Seen in the live runs, not changed here: while a run waits, the Run section's clock keeps counting from run creation, so after a reply "Elapsed" includes the waiting time; the run's state badge reads awaiting-human for both a waiting question and a finished implement.

## Independent review

Two Claude Opus reviews (Sonnet built the code).

First review, whole diff, no blocking bugs; all fixed in 483a742 with tests:
1. Stopping factoryd right after an agent asked lost the question, and a restart could hand the task to review with nothing done. Questions are now stored before the abort check and the next pickup treats that step as asked.
2. A missing structured summary after asking blocked the run. It now counts as asked.
3. A question in a run that then blocked never reached the task. The blocked comment now lists it.
4. A reply was accepted for any open question in the run. Now only the latest asked implement step's questions.
5. A kick during the end of a drain could be dropped. Pending flag added.
6. A reply during shutdown could start a session that was aborted at once. Replies now refuse with `stopping`.

Second review, round-2 diff: the 4 findings and fixes are listed under Response to review. It also noted that two tests read private SDK fields (`_registeredTools`), which an SDK upgrade could break.

## Diff summary

- Core engine (`engine.ts`, `constants.ts`, `operator-question.ts`, `open-questions.ts`, `prompt.ts`, `index.ts`, `engine.test.ts`): the tool and its collector, `runAgentStep`, asked and resume handling, `reply()` and the shared replyable rule, the prompt instruction, the kick pending flag, tests.
- Core store (`migrations.ts`, `store.ts`, `store.test.ts`): `questions` table and its methods.
- Daemon HTTP (`router.ts`, `api-routes.ts`, `auth.ts`, `server.ts`, `reply-routes.test.ts`): POST support, the reply route, `questions` with `open` on the run response, 413 and 503 statuses.
- Daemon process and CLI (`factoryd.ts`, `cli.ts`, `reply.ts`, `reply.test.ts`, `engine-host.test.ts`): engine reply wired into the server, `factory reply`, shutdown test.
- Web (`TaskPage.tsx`, `TaskParts.tsx`, `TaskParts.test.tsx`, `styles.css`, `types.ts`): the Questions section.
- Docs (`systemArchitecture.md`, `repoStructure.md`, `factory-design.md`).
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-01T07:40:18Z

---

Sent back by the user 2026-11-30: (1) show the question and reply on the task page now, (2) load the ask_operator tool up front instead of behind ToolSearch. Setup problem filed separately.

---
<!-- COMMENTS:END -->
