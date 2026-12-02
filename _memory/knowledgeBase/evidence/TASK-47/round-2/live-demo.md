# TASK-47 live demonstration, round 2

Build under test: commit a4e4c6d on `factory/TASK-47-r1` (builds on b274b5a), from a fresh
detached worktree with `pnpm install` and `pnpm -r build`. One factoryd on port 4871 with
its own factory home and a new scratch Backlog.md project holding three tasks, each asking
for a file whose wording is the operator's decision. All runs used claude-haiku-4-5. Total
spend $0.23. The user's own factoryd and `~/.factory` were not touched. The browser was
headless Chromium driven by Playwright in its own process. Round 1 is in
[../live-demo.md](../live-demo.md).

| run | task | what I did |
|---|---|---|
| 1 | TASK-1 | normal reply "Ship small, ship often."; DOM sampled every 50 ms |
| 2 | TASK-2 | vague reply "Make it simple."; the agent asked a follow-up; focus on the page body or status line when it arrived; recorded |
| 3 | TASK-3 | vague reply "Make it short."; I put focus in the Project selector before the follow-up arrived |

Both vague replies made haiku ask a follow-up, so the follow-up case is deliberate this time.

## Criterion 1: after a follow-up, the box shows only the new question, "Reply sent." is a status line above it. Shown.

![follow-up, run 2](vague-4-followup-nocaption.png)

A green block with "Reply sent." sits above the amber box. The amber box holds only the
new question ("I understand the motto should be simple, but I need the specific
text/wording ... What should the motto say exactly?") and a fresh empty reply form.
The page check found one `[role=status]`, `aria-live="polite"`, and `closest('.admonition')` is
false, so it is outside the box. The first (answered) question is in the Questions section
after Steps, with the reply quoted. Full page: [vague-4-followup-full.png](vague-4-followup-full.png).
Run 3: [vague-select-4-followup-full.png](vague-select-4-followup-full.png).

## Criterion 2: focus moves to the box title only from body or status line; focus in another field stays. Shown.

Active element, read from `document.activeElement`:

- Run 2 (focus on the status line, from the reply): when the follow-up box appeared the
  active element was `H3.admonition-title "Question from the agent"`, and still was 0.4 s
  and 3 s later. [vague-3-followup.png](vague-3-followup.png) (the title has a blue focus ring).
- Run 3 (I focused the Project selector before the follow-up came): the active element was
  `SELECT` when the box appeared, and 0.4 s and 3 s later. The selector shows its focus ring
  and the title does not: [vague-select-3-followup.png](vague-select-3-followup.png).

Not covered: focus inside the new reply text box (a user typing the next answer before the
box even exists is not possible), and the focus being on the old text box when the question
changes; I did not test other focus targets than the header selector.

## Criterion 3: no moment with neither form, "Sending reply..." nor "Reply sent.". Shown, with a limit on what I sampled.

Samples every 50 ms from Ctrl+Enter for about 2.2 s, three runs:
[normal-timing.txt](normal-timing.txt), [vague-timing.txt](vague-timing.txt),
[vague-select-timing.txt](vague-select-timing.txt). Each line records whether the form,
"Sending reply...", "Reply sent." and the box title are in the DOM, and `document.activeElement`.
Excerpt, run 1:

```
ms   form   sending sent   box    activeElement
52   false  true    false  false  BODY
101  false  true    false  false  BODY
151  false  false   true   false  DIV.reply-status "Reply sent."
202  false  false   true   false  DIV.reply-status "Reply sent."
POST sent at 5 ms, answered 200 at 122 ms
```

In all three runs the form was already gone at the first sample (about 50 ms), "Sending reply..."
showed until the POST answered (about 110 to 120 ms), then "Reply sent." took focus and stayed.
No sample had none of the three (a script check counted 0 such rows in the normal and vague
runs). Limit: the sampler's first sample is at about 50 ms, so I cannot say what the first
50 ms looked like. The interval is also a timer, not every frame. Note focus is on `BODY` while
"Sending reply..." shows, which is expected since the form had focus and was removed; it moves
to the status line when the POST answers.

## Criterion 4: status line is a green block with a left bar, announced as a status, no default focus ring. Shown.

Computed styles read from the page: `role="status"`, `aria-live="polite"`, background
rgb(227, 244, 232), left border `4px solid rgb(31, 92, 51)`, `outline-style: none`. In
[normal-2-sent.png](normal-2-sent.png) the green block spans the page width with no ring
even though it has focus (the active element is that div). It reads as a confirmation, a clear
improvement over round 1's bare line with a blue ring.

## Recording

[followup-flow.gif](followup-flow.gif), captioned: run waiting, reply typed, Ctrl+Enter, green
"Reply sent.", follow-up arrives, focus moves to the box title.

## The Questions section from round 1 still works. Shown.

[normal-3-reload-full.png](normal-3-reload-full.png): after a reload of TASK-1 (run finished, task in
Pending Review) the answered question is in "Questions" after "Steps", before "Decisions", and nothing
is in the top of the page. Run 3 after reload ([vague-select-5-reload-full.png](vague-select-5-reload-full.png))
shows the first question and its reply in Questions and only the new question in the amber box.
The "Reply sent." status line is gone after a reload, as the implementer said it would be.

## Left on purpose, as stated by the implementer

- The "Reply sent." line stays above the box after a follow-up arrives (seen in run 2 and 3, 3 s
  after the follow-up). It could be read as applying to the new question; the green block above a
  differently coloured box makes it look separate from it, but a reader who sees only the box and
  the green line together may still pair them. Cleared by reload.
- A send that fails after the form has gone shows nothing. I did not exercise this.

## Not shown

- A failed send after the form has gone.
- A question closed without an answer; several answered questions on one page; narrow screens.
- Screen-reader announcement itself; I checked the attributes, not the speech.
- The unit tests; I did not run them.

## Defects

None new found. The status line and the follow-up box behaved as the four criteria describe.
