# TASK-47 live demonstration, round 3

Build: commit 084389c on `factory/TASK-47-r1` (`pnpm -r build` in the prepared worktree). One factoryd on port 4871, own
factory home, new scratch project with three tasks, claude-haiku-4-5, total spend $0.19. Headless Playwright in its own
Chromium. The user's factoryd and `~/.factory` were not touched. Earlier rounds: [../round-2/live-demo.md](../round-2/live-demo.md).

## A. Slow order (POST answers before the live update): shown

Playwright `page.route` delayed every GET under `/api/` except the event stream by 1.5 s (10 GETs delayed), so the POST
200 (at about 120 ms) came well before the refetch. Samples every 50 ms: [slow-timing.txt](slow-timing.txt). Summary:

| ms after Ctrl+Enter | form | box | "Reply sent." | focus |
|---|---|---|---|---|
| 52 to 102 | yes | yes | no | the text box |
| 152 to 1652 | yes | yes | yes | box title (H3.admonition-title) |
| 1701 to 3200 | no | no | yes | DIV.reply-status |

Focus never stayed on BODY after the POST answered; it went from the title to the status line in the same sample the box
disappeared. No sample had neither status nor form. [slow-2-after.png](slow-2-after.png): the green block has a 2 px
green outline.

## B. Normal reply, no delay: shown (no regression)

[normal-timing.txt](normal-timing.txt): the form is gone and "Sending reply..." shows at the first sample (focus on BODY for
2 samples, about 100 ms, the same as round 2), then "Reply sent." appears with focus on DIV.reply-status at about 150 ms and
stays there to the end. No sample had none of form, sending, sent.

## C. Empty status before any reply: shown

[C-empty-status.txt](C-empty-status.txt): the `.reply-status` element is in the DOM with `role="status"`, `aria-live="polite"`,
computed `display: block` (not none), `visibility: visible`, padding 0, border width 0, transparent background, height 0 px, no
text. [C-before-reply.png](C-before-reply.png): nothing visible between the Run summary and the amber box.

## D. Follow-up question: shown

Vague reply "Make it short." and the agent asked again. The sampler ([followup-timing.txt](followup-timing.txt)) ended on
DIV.reply-status as in B. When the follow-up arrived the active element was H3.admonition-title and stayed so 0.5 s later:
[followup-3-arrived.png](followup-3-arrived.png). The green "Reply sent." sits above a box with only the new question; the
title shows its focus ring and the status shows none.

## Defects

None found. Not tested: a failed send, narrow screens, the unit tests.
