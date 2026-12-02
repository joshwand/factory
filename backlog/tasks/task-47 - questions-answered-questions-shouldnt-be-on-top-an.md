---
id: TASK-47
title: >-
  questions: answered questions shouldn't be on top and in admonition anymore
  they
status: Done
assignee:
  - '@factory'
created_date: '2026-12-01T22:11:00Z'
updated_date: '2026-12-02T04:11:03Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
belongs closer to 'steps' since its part of the overall history. ux tbd.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When the agent asks a follow-up question right after a reply, the attention box shows only the new question: no leftover "Reply sent." that makes the new question look answered
- [x] #2 Focus moves to a sensible place (the new question or its reply box) when a follow-up question arrives, instead of dropping to the page body
- [x] #3 Between sending a reply and the confirmation there is no moment where the page shows neither the form nor a sent or sending state
- [x] #4 The reply confirmation looks like a deliberate status message, not a bare line with a focus ring
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 55385cd5-ce65-42e8-9861-7d8826cad281:
Changed: On the task page, answered and no-longer-open questions no longer sit at the top in the admonition. Only questions still waiting for a reply stay in the attention box, along with the reply form and the terminal fallback command. Closed questions (answered, or never answered) now appear in a plain "Questions" section after "Steps" (new `QuestionHistory` component). After a reply is accepted, the "Reply sent." status stays visible and gets focus even once no question is open. Edits are in `packages/web/src/components/TaskParts.tsx` and `TaskPage.tsx`, plus tests. Committed as b274b5a.
Verified: `tsc --noEmit` is clean for packages/web, and the web vitest suite passes (159 of 159). I updated the existing QuestionList tests and added tests for `QuestionHistory`. I did not run the app or look at the page in a browser, and eslint would not run because the repo has no config in the new format.
Left: The exact look of the new Questions section is untested, and the task said the UX was still to be decided. The `.admonition-info` CSS rules are now unused; I left them in place.

Evidence (live demo, 2026-12-01):
Three real runs on a scratch project with claude-haiku-4-5. The agent asked the operator a question in each. I viewed the same factory home on main (ae88d14) and on the fix (b274b5a), took screenshots with headless Playwright, and replied from the page on the fix. Full write-up: [live-demo.md](../../_memory/knowledgeBase/evidence/TASK-47/live-demo.md).

Before the fix, the answered question sits in the blue box near the top of the page:
![before](../../_memory/knowledgeBase/evidence/TASK-47/before-answered-top-crop.png)

After the fix, the box is gone and the question and reply appear in a plain "Questions" section after Steps:
![after](../../_memory/knowledgeBase/evidence/TASK-47/after-answered-steps-crop.png)

| Check | Result | Artifact |
|---|---|---|
| Answered question leaves the top box and moves near Steps | shown | [before-answered-full.png](../../_memory/knowledgeBase/evidence/TASK-47/before-answered-full.png), [after-answered-full.png](../../_memory/knowledgeBase/evidence/TASK-47/after-answered-full.png) |
| An open question still shows in the amber box with the reply form and terminal command; no Questions section while nothing is closed | shown | [after-open-full.png](../../_memory/knowledgeBase/evidence/TASK-47/after-open-full.png) |
| Replying from the page: "Reply sent." stays visible and focused (checked at 0.5 to 9 s), the question moves to history, and the run resumes and writes the reply to the file | shown | [web-reply.gif](../../_memory/knowledgeBase/evidence/TASK-47/web-reply.gif), [after-reply-3-final-full.png](../../_memory/knowledgeBase/evidence/TASK-47/after-reply-3-final-full.png) |
| Tests | not rerun for this demo; the implementer reported web 159 of 159 | |

Found during the demo (open questions for you):
1. If the agent asks a follow-up question right after a reply, "Reply sent." stays in the amber box above the new question, so the new question can look already answered. Focus also drops to the page body when the new question arrives. Screenshot: [followup-question-after-vague-reply.png](../../_memory/knowledgeBase/evidence/TASK-47/followup-question-after-vague-reply.png).
2. For a few hundred milliseconds after sending, the form has gone and "Reply sent." has not appeared yet. It resolves by itself.
3. "Reply sent." is a small plain line with only the browser focus ring, so it looks unfinished.

Not shown: a question closed without an answer, several answered questions on one page, and narrow screens.

Send-back rounds 2 and 3 (2026-12-01):
I resumed the implementer session 55385cd5 in its worktree twice with `claude -p --resume`, because factory has no send-back yet (TASK-20). Code on factory/TASK-47-r1: a4e4c6d (round 2: the four send-back criteria) and 084389c (round 3: fixes from an independent Opus review of a4e4c6d). Nothing is merged. Diff: `git diff dc1364f factory/TASK-47-r1`. Session cost: $1.23 and $1.31. Live demos: $0.42 more in Haiku runs.

After a follow-up question, "Reply sent." is a green line above the box, and the box holds only the new question, with focus on its title:
![follow-up](../../_memory/knowledgeBase/evidence/TASK-47/round-2/vague-4-followup-nocaption.png)

| Item | Result | How it was shown | Artifact |
|---|---|---|---|
| AC #1 follow-up question shows alone in the box | shown | Real follow-up question after a vague reply; the status line is outside the box | [round-2/live-demo.md](../../_memory/knowledgeBase/evidence/TASK-47/round-2/live-demo.md), [followup-flow.gif](../../_memory/knowledgeBase/evidence/TASK-47/round-2/followup-flow.gif) |
| AC #2 focus on a follow-up question | shown | activeElement was the box title when the follow-up arrived; with focus in the Project selector it stayed there | [vague-timing.txt](../../_memory/knowledgeBase/evidence/TASK-47/round-2/vague-timing.txt), [vague-select-timing.txt](../../_memory/knowledgeBase/evidence/TASK-47/round-2/vague-select-timing.txt) |
| AC #3 no gap after sending | shown, from 50 ms on | DOM sampled every 50 ms in 4 real replies, including one with the run refetch delayed 1.5 s so the server answers first. Every sample had the form, "Sending reply..." or "Reply sent." Focus went to the status line and never stayed on the body. | [round-3/slow-timing.txt](../../_memory/knowledgeBase/evidence/TASK-47/round-3/slow-timing.txt), [round-3/normal-timing.txt](../../_memory/knowledgeBase/evidence/TASK-47/round-3/normal-timing.txt) |
| AC #4 confirmation looks deliberate | shown | Green block with a left bar, role=status, green outline on keyboard focus | [slow-2-after.png](../../_memory/knowledgeBase/evidence/TASK-47/round-3/slow-2-after.png) |
| Round 1 Questions section | still works | Answered questions under Questions after Steps | [round-2/normal-3-reload-full.png](../../_memory/knowledgeBase/evidence/TASK-47/round-2/normal-3-reload-full.png) |
| Tests | pass | On 084389c the web suite passes 166 of 166 and tsc --noEmit is clean. The new focus test fails with round 3's TaskParts.tsx change reverted. | [tests-084389c.txt](../../_memory/knowledgeBase/evidence/TASK-47/round-3/tests-084389c.txt) |

Independent review of a4e4c6d (Opus): (1) Focus fell to the page body if the server answered before the live update. The local demo never hit that order. Fixed in 084389c, with a test, and shown live with the delay. (2) No visible focus cue on the status line. Fixed. (3) The empty status was display:none and out of the accessibility tree. Fixed: it is now an empty block with zero height ([round-3/live-demo.md](../../_memory/knowledgeBase/evidence/TASK-47/round-3/live-demo.md)). It also noticed that ReplyForm.test.tsx has a duplicated describe block from before round 1. I left that alone.

Left on purpose: after a follow-up question, the old "Reply sent." stays above the new box until a reload. If a send fails after a live update has removed the form, no error shows. Not tested: narrow screens, a question closed without an answer, and what a screen reader actually says.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-01T22:17:20Z

---

executor: factory dc1364f
run: 5
starting: worktree

---

author: @josh
created: 2026-12-02T00:01:06Z

---

Sent back after the live demo (2026-12-01). Round 1 (b274b5a on factory/TASK-47-r1) works for the main case; build on that branch rather than starting from main. Problems found, now acceptance criteria 1 to 4: [followup-question-after-vague-reply.png](../../_memory/knowledgeBase/evidence/TASK-47/followup-question-after-vague-reply.png), [web-reply.gif](../../_memory/knowledgeBase/evidence/TASK-47/web-reply.gif), details in [live-demo.md](../../_memory/knowledgeBase/evidence/TASK-47/live-demo.md). Verify with a real run in the browser, including a follow-up question.

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Answered and closed questions moved out of the attention box at the top of the task page into a plain Questions section after Steps. Open questions stay in the box with the reply form. The reply confirmation is a green status line above the box. A follow-up question shows alone in the box and takes focus unless the user is in another field. While a reply is in flight, "Sending reply..." covers the gap. Approved by the user on 2026-12-01 and merged to main as 1a39520 (round 1 b274b5a, send-back rounds a4e4c6d and 084389c). Shown in live browser demos on real Haiku runs (evidence in _memory/knowledgeBase/evidence/TASK-47, including round-2 and round-3). Web tests pass on main after the merge, 168 of 168, and tsc is clean. Left: a failed send after the form has gone shows no error; after a follow-up the old "Reply sent." stays until a reload; narrow screens and actual screen reader speech were not tested.
<!-- SECTION:FINAL_SUMMARY:END -->
