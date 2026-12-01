---
id: TASK-33
title: Agents can ask the operator a question
status: Done
assignee:
  - '@claude'
created_date: '2026-11-29T02:31:53Z'
updated_date: '2026-12-01T21:00:44Z'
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
- [x] #1 Every agent step has a factory-provided MCP tool that records a question and tells the agent to end its turn
- [x] #2 After that turn the step ends, the run waits in awaiting-human, and the question is stored on the run and added as a task comment
- [x] #3 A reply resumes the same session with the reply as the next prompt (CLI command for now; the web app uses the same path later)
- [x] #4 Step prompts tell agents to ask rather than guess, narrow scope or substitute an easier task
- [x] #5 Demonstrated once live: a session asks, the reply resumes it, and the run continues
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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

- Branch `task-33`, 15 commits on top of main e9d6276, nothing merged into main.
  - First round: 6497c9d (core), deb3ebe (daemon), 483a742 (fixes from review 1), 4d18f76 (docs).
  - Second round: ec2456d (tool loaded up front), 74ba6ce (Questions section), e5fdccc, be7f58f, b372e74 (fixes from review 2).
  - Third round: 9b4d232, ee24a76, 661dde2 (reply box and callout), 20c296e, 7ef3c14 (fixes from review 3), cfd7b44 (fix found in the browser).
- Diff: `git diff main...task-33`. A built worktree of the branch is at /tmp/factory-task33.
- To try it: run a factoryd built from the branch, give it a task whose wording only you can decide, open the task page when the run waits, and answer in the box. The full demo record is in [live-demo.md](../../_memory/knowledgeBase/evidence/TASK-33/live-demo.md).

## Response to review

Send-back of 2026-11-30 (your 1b, 2b, 3a):
1. Question on the task page: done (Questions section after the Run section).
2. Tool loaded up front: done with the Agent SDK's `alwaysLoad`; in the live runs the agent's first tool call was `ask_operator`.
3. Setup problem filed as TASK-44.

Requests of 2026-12-01 (answer in the web app, admonition styling):
4. Reply box: under a waiting question, a "Your reply" box with Send (Cmd or Ctrl+Enter also sends). It posts to the same `POST /api/runs/:id/reply` route as the CLI. On success the box shows "Reply sent." and the reply; a refusal keeps your text and says why in plain words; a reply over the server's 64 KB limit turns Send off with a message. The CLI command stays as a smaller "Or from a terminal:" line.
5. Callout: the whole Questions section is one callout box titled "Question from the agent", amber while a question waits, blue once it is answered. Text contrast is at least 5.4:1 on both backgrounds (computed by the reviewer).
   ![Waiting](../../_memory/knowledgeBase/evidence/TASK-33/web-waiting-section.png)
   ![Refused from a stale page](../../_memory/knowledgeBase/evidence/TASK-33/web-refused.png)
   ![Replied](../../_memory/knowledgeBase/evidence/TASK-33/web-replied.png)

## What changed for you

- An agent that hits a decision the task does not settle asks instead of guessing. The run stops in awaiting-human (listed in the board's Needs you strip), the task stays In Progress with a `question: ...` comment, and the task page shows the question in an amber callout with a reply box.
- You answer in the box, or with `factory reply <run-id> -` in a terminal. factoryd stores the reply, comments it on the task and resumes the same Claude session with "The operator replied to your question:" plus your text. The run then carries on to Pending Review.
- A reply to a run that is not waiting, or a second reply, is refused with a readable message.

## Changes nobody asked for

- Database migration 3 (`questions` table).
- The HTTP router accepts POST routes; `POST /api/runs/:id/reply` is factoryd's first write route, used by both the CLI and the page.
- The engine's `kick()` no longer drops a wake-up that arrives while a drain is finishing; this also affects the watcher's kicks.
- During shutdown, replies are refused with `stopping` (HTTP 503).
- The test fake runner records session ids the way the real runner does.
- `questions` (with `open`) on the run API response; web `postReply` client; the task page's run loader gained a reload function.
- The reply size limit is copied into the web code (`ReplyForm.tsx`) with a comment naming the server constant; nothing checks that the two stay equal.

## Evidence per criterion

| Item | Result | How it was shown | Artifact |
|---|---|---|---|
| AC1 Every agent step has a factory-provided MCP tool that records a question and tells the agent to end its turn | shown | Engine passes the always-loaded `factory` server to the runner; tool handler test; live transcripts show the tool call and its "End your turn now" result | engine.test.ts; live-demo.md |
| AC2 After that turn the step ends, the run waits in awaiting-human, the question is stored on the run and added as a task comment | shown | Engine tests; live: step `asked`, run awaiting-human, question row, task comment, In Progress, page callout | live-demo.md; [web-waiting-section.png](../../_memory/knowledgeBase/evidence/TASK-33/web-waiting-section.png) |
| AC3 A reply resumes the same session with the reply as the next prompt (CLI command; web app uses the same path later) | shown | 7 live runs: replies through the CLI (runs 1 to 4) and the page (runs 5 to 7) resumed the asked step's session id and the run reached Pending Review with the reply committed; route, CLI and page tests | live-demo.md; [web-replied.png](../../_memory/knowledgeBase/evidence/TASK-33/web-replied.png); reply-routes.test.ts, reply.test.ts, ReplyForm.test.tsx |
| AC4 Step prompts tell agents to ask rather than guess, narrow scope or substitute an easier task | shown | `ASK_OPERATOR_INSTRUCTION` in the implement prompt, prompt test | prompt.ts, engine.test.ts |
| AC5 Demonstrated once live | shown | Runs 1 to 7 on a scratch repo with Haiku, the last on the final build | live-demo.md |
| DoD1 systemArchitecture.md and repoStructure.md reviewed | shown | Store, runner, engine, HTTP API, CLI and web task page bullets, a live-behaviour note; repoStructure lists the new files | commits 4d18f76, ec2456d, 74ba6ce, b372e74, 661dde2, 7ef3c14 |
| DoD2 Design doc reconciled | shown | Section 6 "Operator questions" describes the asked state, the active task status, one reply for several questions, the reply route, the task page reply box and `factory reply` | commits 4d18f76, 74ba6ce, 661dde2 |
| DoD3 Narrow tests pass, full `pnpm -r test` passes | shown | Full run on task-33 at cfd7b44: web `Tests 150 passed (150)`; core `Tests 194 passed / 2 skipped (196)`; daemon `Tests 106 passed (106)`. One earlier full run had a daemon config-watcher test fail once; it passed 5 runs out of 5 alone and in every full run since, and round 3 changed no daemon code | terminal output |

## Deviations, judgment calls and open questions

1. One reply answers every question the agent asked in that turn.
2. If the agent asks and the SDK then gives up on the structured summary, the step still counts as asked. A real limit (turns, budget, time) after asking blocks the run, and the blocked comment lists the unanswered questions; those cannot be answered.
3. Only the implement step exists today, so "every agent step" is met by one shared helper (`runAgentStep`) that the verify, review and fix steps will call. The Codex reviewer (TASK-35) will need its own way to offer the tool.
4. The page shows the run number counted per task ("Run #1") while the terminal command uses factory's global run id. The box makes this matter less; leave it?
5. factoryd answers a reply only after it writes the task comment through the backlog CLI (about 100 ms here). The page handles either order, but the request could answer first and comment afterwards. Leave it?
6. Seen in the live runs, not changed here: the Run section's clock keeps counting while a run waits; the state badge reads awaiting-human both for a waiting question and for a finished implement.

## Independent review

Three Claude Opus reviews (Sonnet built the code).

Review 1, whole first-round diff, all fixed in 483a742 with tests: a question lost when factoryd stopped right after an agent asked; a missing structured summary after asking blocked the run; a question in a blocked run never reached the task; a reply accepted for any open question in the run; a dropped engine wake-up; a reply during shutdown starting a doomed session.

Review 2, round 2, all fixed in e5fdccc to b372e74: a shell-unsafe reply command (double quotes expand `$VAR` and backticks; the page now shows the standard-input form); a wrong run for one frame after switching runs; the page and engine using different rules for "waiting" (now one shared function and an `open` flag); write order that briefly showed "Not answered".

Review 3, the reply box, all fixed in 20c296e and 7ef3c14: a reply finishing after a run switch overwrote the new run's view (serious); the reply's response discarded a newer live refresh; an unreadable message for a reply over 64 KB; the callout title was not a heading; focus and announcements around a send; a faint text box border; Ctrl+Enter key repeat resending.

Browser check after review 3 found one more: "Reply sent." and the focus move were lost because the live update removed the form before the reply response arrived. Fixed in cfd7b44 and confirmed in the browser (run 7).

## Diff summary

- Core engine (`engine.ts`, `constants.ts`, `operator-question.ts`, `open-questions.ts`, `prompt.ts`, `index.ts`, `engine.test.ts`): the tool and its collector, `runAgentStep`, asked and resume handling, `reply()` and the shared replyable rule, the prompt instruction, the kick pending flag, tests.
- Core store (`migrations.ts`, `store.ts`, `store.test.ts`): `questions` table and its methods.
- Daemon HTTP (`router.ts`, `api-routes.ts`, `auth.ts`, `server.ts`, `reply-routes.test.ts`): POST support, the reply route, `questions` with `open` on the run response, 413 and 503 statuses.
- Daemon process and CLI (`factoryd.ts`, `cli.ts`, `reply.ts`, `reply.test.ts`, `engine-host.test.ts`): engine reply wired into the server, `factory reply`, shutdown test.
- Web (`lib/api.ts`, `lib/api.test.ts`, `lib/types.ts`, `ReplyForm.tsx`, `ReplyForm.test.tsx`, `TaskPage.tsx`, `TaskPage.reply.test.tsx`, `TaskParts.tsx`, `TaskParts.test.tsx`, `styles.css`): reply client, the reply box, the callout, run reload after a reply.
- Docs (`systemArchitecture.md`, `repoStructure.md`, `factory-design.md`).

Approved by the user 2026-12-01 with one change (the Run cell shows the global run id, c5d01b7, screenshot ../../_memory/knowledgeBase/evidence/TASK-33/run-id.png). Merged into main as 37e730b. Full run on main after the merge: web Tests 150 passed (150); core Tests 194 passed / 2 skipped (196); daemon Tests 106 passed (106).
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-01T07:40:18Z

---

Sent back by the user 2026-11-30: (1) show the question and reply on the task page now, (2) load the ask_operator tool up front instead of behind ToolSearch. Setup problem filed separately.

---

author: @claude
created: 2026-12-01T20:37:10Z

---

User 2026-12-01: add a reply box to the task page so a waiting question can be answered in the web app, using POST /api/runs/:id/reply.

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Any agent step gets an always-loaded ask_operator tool (in-process MCP server factory). After asking, the step ends asked, the run waits in awaiting-human, the question is stored (questions table) and commented on the task, and the task stays In Progress. The operator answers in the task page (amber callout with a reply box) or with factory reply <run-id> -; both use POST /api/runs/:id/reply, and the engine resumes the same session with the reply. Implement prompts tell agents to ask rather than guess. Built by Sonnet agents; three Opus reviews and two browser checks, all findings fixed; seven live runs on a scratch repo. Follow-ups: TASK-44 (asdf backlog shim when factoryd starts outside a .tool-versions folder); the Codex reviewer (TASK-35) needs its own way to offer the tool; the web reply size limit is a copy of the server constant.
<!-- SECTION:FINAL_SUMMARY:END -->
