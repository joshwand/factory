# TASK-47 live demonstration

Answered questions on the task page: top attention box (before) versus a "Questions"
section after "Steps" (after).

Two factoryd instances, each with its own factory home, on the same scratch project
(a Backlog.md repo with three tasks, each asking for a file whose wording "is the
operator's decision and is not written anywhere in this repo"). All runs used
claude-haiku-4-5. Total spend for all runs: $0.24.

| | build | factory home | port |
|---|---|---|---|
| before | main at ae88d14 | `/tmp/t47/home-before` | 4872 |
| after | branch `factory/TASK-47-r1` at b274b5a | `/tmp/t47/home` | 4871 |

Both builds came from fresh detached worktrees (`pnpm install`, `pnpm -r build`). The
runs were made by the after daemon. Once run 1 was answered and all three runs had
paused, I stopped it, copied the whole home directory (database included, no edited
rows) to `home-before`, and started both daemons. So both builds show the same
real runs. The user's own factoryd (port 4747) and `~/.factory` were not touched.

How the data was made:

1. Three tasks (TASK-1 slogan.txt, TASK-2 motto.txt, TASK-3 tagline.txt) were set to
   Up Next with assignee `@factory`. Each run asked the operator a question and paused.
2. Run 1 was answered with `factory reply 1 "Ship small, ship often."`. Step 5
   resumed the same session and wrote `slogan.txt` with that text.
3. Runs 2 and 3 were left open for points 2 and 3 below.

## 1. Answered question, before and after (TASK-1, run 1)

Full pages: [before](before-answered-full.png), [after](after-answered-full.png).

Before: the answered question sits in the blue box above Evidence. It is the first
thing under the Run summary.

![before, top](before-answered-top-crop.png)

After: nothing sits between the Run summary and Evidence. The question and its reply
appear after the Steps table under a "Questions" heading.

![after, top](after-answered-top-crop.png)
![after, steps and questions](after-answered-steps-crop.png)
(before, same area for comparison: [before-answered-steps-crop.png](before-answered-steps-crop.png), which has no Questions section)

The claim holds. The page order after the change is Run, Evidence, Diff, Description,
Acceptance criteria, Definition of done, Steps, Questions, Decisions.

## 2. Question still open, fix build (TASK-2, run 2, before replying)

[after-open-full.png](after-open-full.png). The amber attention box still shows the
question, "Waiting for your reply", the reply text box, a disabled Send button, and the
terminal fallback `factory reply 2 -` with a Copy button. There is no "Questions"
section yet, because the only question is the open one. The main build renders the same
page ([before-open-full.png](before-open-full.png)); I compared the two by eye and they
look identical.

## 3. Reply from the web page on the fix build (TASK-2, run 2)

Recording: [web-reply.gif](web-reply.gif) (captions say what is happening). Typed
"Less setup, more shipping." and pressed Ctrl+Enter with Playwright in its own headless
Chromium.

![typed](after-reply-1-typed.png)
![sent](after-reply-2-sent.png)

Measured in the page after the key press (`document.activeElement` and page text),
by a Playwright script:

| time after Ctrl+Enter | "Reply sent." visible | focused element |
|---|---|---|
| 100 ms | no | body |
| 500 ms (POST `/api/runs/2/reply` returned 200 before this) | yes | the "Reply sent." paragraph |
| 1.5 s, 3 s, 6 s, about 9 s | yes | the "Reply sent." paragraph |

So the implementer's claim holds: "Reply sent." stays visible and has focus, and it still
did after the run moved on. In the same page the attention box was gone, and a
"Questions" heading existed after "Steps". At 100 ms the page had already dropped the
open-question box (the live update arrived before the POST answered) and had not yet
shown "Reply sent.", so for a few hundred milliseconds the page showed no form and no
status. That gap is brief. Step 5 then ran and finished; the run ended with
`motto.txt` containing "Less setup, more shipping." and the task in Pending Review.
Final page: [after-reply-3-final-full.png](after-reply-3-final-full.png). The answered
question is in the Questions section, with the reply quoted and the reply time.

Note that the "Reply sent." line is a small plain line with a blue focus ring around
it (the browser's focus outline on a paragraph). It reads as a leftover rather than a
deliberate confirmation. In the final reload the line is gone (it is only in-page
state), which is expected.

### Follow-up question case (TASK-3, run 3), found by accident

My first web reply to run 3 was the vague "Make it simple." and the agent asked a second
question. The page then showed "Reply sent." above the new open question inside the
attention box, and the first question and its answer in the Questions section:
[followup-full.png](followup-full.png) (after a reload, so "Reply sent." is gone),
and the live view [followup-question-after-vague-reply.png](followup-question-after-vague-reply.png).

Two points from this case:

- When the second question arrived, focus moved from the "Reply sent." line to the
  page body (checked: focused element was `BODY` about 15 s after sending, with
  "Reply sent." still on the page). The new form replaced the old one without taking
  focus, so a keyboard user would lose their place.
- "Reply sent." appears inside the amber box for the previous question's reply, above
  the new question's text, which can read as if the new question had just been answered.

Neither is a failure of the TASK-47 criterion, but both are loose ends in the new
behavior.

## 4. How the new section looks

- Heading "Questions" uses the same heading style as "Steps" and "Decisions", with the
  same spacing above it as between other sections. It sits directly under the Steps
  table, then a thin rule, then "Decisions".
- Each entry is plain text on the page background: the question in normal weight,
  then "Asked <time>" in small grey text, the reply as a block quote with a thin
  grey left bar, then "Replied <time>" in small grey text. There is no card, colour
  or icon, so it reads as part of the history rather than as an alert.
- It is short and quiet. With several questions it would be a stack of identical
  blocks; I did not test more than one answered question on a page.
- Where the box used to be, the top of the page now has an empty band of about
  50 px between the Run summary and Evidence ([after-answered-top-crop.png](after-answered-top-crop.png)).
  It is slightly larger than the gaps between other sections, but not odd.
- The empty-section case: a run with only an open question has no "Questions" heading
  at all (point 2), so the section appears only once a question has been answered or
  closed.

## Not shown

- A run with a question that was closed without an answer (the section's other case).
- More than one answered question on one run.
- Narrow screens.
- The test suite; the implementer ran it and I did not re-run it.
