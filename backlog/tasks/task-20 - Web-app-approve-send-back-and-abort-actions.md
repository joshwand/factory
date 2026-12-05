---
id: TASK-20
title: 'Web app: approve, send back and abort actions'
status: To Do
assignee:
  - '@factory'
created_date: '2026-11-28T06:37:54Z'
updated_date: '2026-12-05T20:45:26Z'
labels:
  - m3
  - web
  - engine
dependencies:
  - TASK-64
  - TASK-71.3
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 12500
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The review page needs the buttons that drive the engine's decision handling, with the outcome shown live (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Demonstrated end to end on a scratch repo through the web app
- [ ] #2 An agent question can be answered inline from the board and from the task page, which resumes the run
- [ ] #3 Send back (with a comment box) and Abort buttons call the API and show the outcome; Abort here covers runs with a live session (the blocked-run Abort and Retry buttons are TASK-58, and Approve is TASK-64)
- [ ] #4 Send back with a comment is also offered on a run waiting for plan approval (decision-1) and shows the revised plan when it arrives
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Preconditions

- Start only after TASK-31 (engine approve, send back and live-session abort) and TASK-29 (findings, verify output and evidence on the review page, including the open question at the top) are merged. This task builds the web side of their routes and layout.
- Before coding, read TASK-31's final summary and `packages/daemon/src/http/api-routes.ts` for the routes it added, their request bodies, response shapes and error codes. The steps below assume `POST /api/runs/:id/approve`, `POST /api/runs/:id/send-back` with `{ comment }`, and `POST /api/runs/:id/abort` extended to runs with a live session, all behind the same auth as `/reply`, with error codes for wrong state, a merge that waits for the main checkout (dirty or off base), a merge conflict, base moved (re-verify first), `stopping` and `not-found`. If TASK-31 delivered something different, follow what it delivered; if a route this task needs is missing, call `ask_operator` instead of adding engine behavior here.

## Steps

1. API client (`packages/web/src/lib/api.ts`). Widen `RunAction` to the new actions and let `postRunAction` send an optional JSON body (the send-back comment). Pull the error-body parsing shared by `postReply` and `postRunAction` into one helper. Tests in `api.test.ts` for each action, the body, and error code parsing.
2. Shared error messages and post function. Move `actionErrorMessage` out of `BlockedActions.tsx` into `lib/` and extend it with one plain-language message per TASK-31 error code (merge waiting, with the reason the server gives; conflict; re-verifying because base or the worktree moved; not awaiting review). Branch on `ApiError.code` only, never on message text. `BlockedActions` keeps its current messages. Its `PostRunAction` type is `(runId, action)`; add the body as an optional third argument so its tests still pass unchanged.
3. What a run waits on. Add one function in `lib/runs.ts` that says whether a run waits on a question, on review, on an unblock, or on nothing. Today `awaiting-human` covers both a question and a finished run, so it must use the questions' `open` flag (the same rule as the engine's `replyableQuestions`). The review actions and the reply box use this function so they are never shown together.
4. Daemon: open question on the run summary. The board only has `RunSummary`, which has no question. Add the open questions (id and text) to `summarizeRun` in `api-routes.ts`, built from `replyableQuestions` (it returns early unless the run is awaiting-human, so the board stays cheap), and to the web `RunSummary` type. `summarizeRun` is also spread into the run detail response, so update the detail type and its tests. `useFactoryData` patches a known run in place from SSE `run` messages (`applyRunMessage` in `lib/state.ts` copies only state, outcome, updatedAt and elapsedMs) and refetches only for an unknown run, so a new question would stay off the board until reload. Fix: in the `run` handler, refetch that project's tasks (`loadTasks(msg.projectSlug)`) when the message's state is `awaiting-human`. Confirm in the engine that the question row is committed before the run state changes, or the refetch can miss it. Daemon test for the summary field; web test for the refetch. Section 9 of the design says run messages carry everything the UI shows so it does not refetch; amend that sentence.
5. `ReviewActions` component (new, next to `BlockedActions`, same structure: in-flight guard that disables all buttons, error under the buttons, `mounted` ref, `onDone` callback). Shown for a run that waits on review:
   - Approve: posts approve. Success shows the outcome (merged, task done). A merge that waits or conflicts shows the server's reason and leaves Approve available to try again.
   - Send back: opens a comment box; Send is disabled while the comment is empty or over the server's size limit (copy the limit as `ReplyForm` does, with a comment naming the server constant); Cmd or Ctrl+Enter sends; on refusal the text is kept.
   - Abort: asks for confirmation, then posts abort. Also shown on runs with a live session (any open state other than blocked and awaiting-human), since TASK-31 covers that case; blocked runs keep `BlockedActions`.
   - Guard against a response arriving after the page switched runs (the bug TASK-33's review 3 found in `ReplyForm`): ignore responses for a run id that is no longer shown.
6. Task page (`TaskPage.tsx`). Render `ReviewActions` in the Run section beside `BlockedActions`, using `shownRun` the same way, with `onDone` calling `reloadRun()`. `DecisionHistory` (`TaskParts.tsx`) shows the raw kind, so `send_back` appears with its underscore: map kinds to labels (Approved, Sent back, Aborted) and update any `TaskParts.test.tsx` assertion on the raw kind. The `decisions` table has no actor column (TASK-58 put the actor in the comment, "aborted by web"), so the history shows kind, time and comment, and this task adds no actor column.
7. Board inline reply (`NeedsYou.tsx`, `Board.tsx`). Use the step 3 function on each Needs you item: an item waiting on a question shows the question text and a `ReplyForm` (reuse it as is: props `runId`, `post`, `onReplied`, posting to `/api/runs/:id/reply`); an item waiting on review shows "ready for review" instead of the raw state; blocked items stay as they are (the card already has `BlockedActions`). `onReplied` refetches that project's tasks so the item leaves the strip at once rather than waiting for the next live update. The task page reply box from TASK-33 and TASK-29 stays; only verify it still resumes the run.
8. Styles in `styles.css`, following the blocked-actions and question callout styles. Text contrast at least 4.5:1.

## Verification plan

- AC2 (buttons call the API and show the outcome, including a refused or conflicting merge): jsdom tests for `ReviewActions`: each button posts the right route and body; success; each error code's message; merge waiting and conflict keep Approve enabled; empty comment blocks Send; over-limit comment; double click; Abort confirmation cancel and accept; response after a run switch ignored; shown only for the right run states. Regression: `BlockedActions.test.tsx`, `ReplyForm.test.tsx`, `TaskPage.reply.test.tsx` unchanged and passing; `TaskParts.test.tsx` passing with only the decision label assertions changed.
- AC3 (answer a question from the board and the task page): jsdom test for the Needs you reply (question text, post, error kept); daemon test for the open question on the summary; web test that an SSE `awaiting-human` run message refetches the tasks and brings the new question onto the board; test that review-ready items say "ready for review".
- AC1 (end to end on a scratch repo through the web app): a scratch project with its own `FACTORY_HOME` and port (do not touch the user's factoryd on 4747), a cheap model and a small task. Headless Playwright screenshots of:
  1. a run in review with the three buttons;
  2. Send back with a comment, the fix round running, and the run back in review with the send-back in the decision history;
  3. Approve refused because the main checkout is dirty, with the reason shown; then clean it and Approve again, merged, task done;
  4. a conflicting merge (commit a conflicting change to base before Approve), showing whatever TASK-31 does with it;
  5. Abort during implement, the session stopped and the run aborted;
  6. an agent question answered from the board, and the run resuming.
  Save screenshots and a notes file with the database rows and task comments under `_memory/knowledgeBase/evidence/TASK-20/`.
- DoD: update the web app bullets in `systemArchitecture.md`, the new files in `repoStructure.md`, and section 9 of `factory-design.md` (where the actions sit, the board reply in the Needs you strip, Abort confirmation, the refetch on an awaiting-human run message). Narrow tests per package while working, then `pnpm -r typecheck` and one full `pnpm -r test`, with the summary line in the notes.

## Edge cases

- The run changes state between render and click (another tab, the engine moving on): the server refuses, the message says so, and the live update redraws the page.
- Approve when base or the worktree moved: TASK-31 re-runs verify and review first; the page shows the run back in progress, not an error.
- A run that waits on a question shows the reply box and no review actions; a review-ready run shows no reply box.
- factoryd shutting down (503 `stopping`), signed out (401), factoryd unreachable: same messages as `BlockedActions`.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-03: plan revision UI added per decision-1; builds on TASK-71.3 (plan view on the task page).
<!-- SECTION:NOTES:END -->
