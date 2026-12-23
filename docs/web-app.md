# The web app

The web app is where you approve plans, answer agent questions and review finished work. This page walks through it screen by screen, with the buttons named as they appear. For what each step of a run does, see [How a task moves through factory](workflow.md); for the `factory` command that opens the app, see [the command line reference](cli.md).

The screenshots on this page are generated from recorded runs by a script, so they can be refreshed after a change to the app; see [Refreshing the docs screenshots](screenshots.md).

## Signing in

factoryd serves the app on a local port and only answers a browser that carries its sign-in token. Run:

```
factory open
```

It opens the app in your browser and signs it in: the URL it opens carries the token, and the browser keeps a session cookie afterwards. `factory open --print` prints the URL without opening it, which is useful when you want a different browser. It exits 1 when factoryd is not running; start it with `factory start`.

A browser that has no session shows the app's frame and a red banner naming the failed request (`/api/projects failed with 401: missing or invalid token`), with nothing under it:

![The app without a session: a red banner reports a 401 and the page stays empty](images/signed-out.png)

The same happens after factoryd restarts and its token changes. Run `factory open` again. A button that fails for the same reason says "Your session is not signed in. Run `factory open` to sign in again", and the live updates stop with a banner that says the same.

## The board

The board is the front page (the **Board** link at the top). It has one column per Backlog status of the project and a card for each task. A task that has a run shows the state of that run on its card. The **Project** menu at the top right limits the board to one project.

![The board with the Needs you strip above the columns](images/board.png)

The **Needs you** strip above the columns lists every run that is waiting for a person: a plan to approve (**Plan ready for you**), a question to answer (a collapsed **Show question** section holds the question text, with the reply box below it), finished work to review (**Ready for review**) and a blocked run. It shows how many there are in its heading. Click a card to open its task page. The page keeps itself current: there is no need to reload it.

## The task page

A task page shows everything about one task and its latest run, top to bottom:

- the task: title, status, description, acceptance criteria and subtasks;
- **Run**: the state of the run, its cost and the buttons that apply to that state;
- the plan, once the plan agent has written one;
- **Evidence**, once the run has produced it (see The evidence page);
- **Steps**: each agent step of the run;
- **Questions**, when an agent asked something;
- **Decisions**: the choices the agents recorded;
- **Diff**: the changes the run made (see The diff).

The Run section is the part that changes with the run's state. A run that waits for you has its buttons there; a run that is working shows the current step.

![The task page of a finished run: task, Run section, evidence, steps, decisions and diff](images/task-page.png)

## Plan review and approval

When the plan agent is done, the run waits in **Plan ready for you** and the task page shows the plan under the heading **Spec Review**: the implementation plan, the verification plan, any proposed changes to the acceptance criteria, and the context files the implementer will read first. A note warns you if the task changed after the plan was made.

![A plan waiting for approval, with the Plan actions at the top](images/plan-review.png)

Read the plan, then choose:

- **Approve specification** asks "Approve this specification? The run then claims the task and starts implementing." Press **Confirm approve specification** to go ahead or **Cancel** to back out. The page then says "Plan approved. The run moves on to implement."
- **Abort** ends the run. The task stays in the ready status.

The plan can also be sent back with a comment so the plan agent revises it; the comment box is the one described under Approve and send back. The earlier versions of a plan, and the comments it was sent back with, stay on the page under **Earlier versions**.

## Answering an operator question

An agent that cannot go on without you asks a question. The run waits, the card goes into the Needs you strip, and the task page shows **Question from the agent** with the question text. Under it is the reply form:

![A question from the agent with the Your reply box and Send button](images/operator-question.png)

Type the answer in **Your reply** and press **Send** (Ctrl+Enter or Cmd+Enter also sends). The page confirms with "Reply sent." and the run picks up where it stopped. Questions that were answered stay on the page as history. The same can be done from a terminal with `factory reply <run-id> <text>`.

A run with an open question cannot be approved or sent back until the question is answered.

## The evidence page

When a run finishes its verify and review steps, factory assembles an evidence page and the run waits in **Ready for review**. The **Evidence** section of the task page is that page. It is written for a reader who has not watched the run, and it starts with what needs your attention:

![The Evidence section: scorecard, problems, walkthrough and coverage](images/evidence-page.png)

- **Scorecard**: a row of five cells (Correctness, Completeness, Verification, Compliance and Agent decisions), each with a green, yellow or red dot and a few words. Read it first; all green means the verifier and the reviewer had nothing to report.
- **Problems**: what the verify and review steps found, grouped, with the actual result and a proposed fix for each. Factory does not apply the fixes. Adopt them by putting them in a send-back comment, or leave them. The section is missing when there is nothing to report.
- **Decisions the agent made**: choices the agents made on their own where the task did not say what to do, each with a severity dot. Look here for choices you may want to overrule. The same decisions are listed under **Decisions** further down the task page.
- **Walkthrough** and **Coverage**: what the verifier did for each acceptance criterion, the log files that prove it, and a table with one row per requirement: its status, how it was checked (observed, read, test), the quoted proof and what the review made of it.
- **Check after merge**: this section appears only when the verifier or the reviewer flags a requirement that can only be checked once the work is merged (for example behaviour that depends on another branch or on a deployed service). Each line names the requirements it covers and the check to run. The same requirement also raises a yellow problem titled "... can only be checked after merge", so it shows in the scorecard. Nothing blocks the approval; the section is a reminder of what to check yourself after you approve.

Below the page, **Evidence files** lists every file the run saved (logs, reports, screenshots) so you can open the proof behind a statement.

## The diff

The **Diff** section shows what the run changed against the point where its branch left the base branch. It lists the files first, each with its status (added, modified, deleted, renamed) and the number of added and removed lines. Under the list each file has its own block: click the file name to fold or unfold it. Files of up to 400 changed lines start open, longer ones start folded.

![The diff of the run: file list, then the lines of each file](images/diff.png)

## Approve and send back

A run in **Ready for review** shows these buttons in its Run section:

![The review buttons with the confirm step of Approve and the Send back comment box open](images/review-actions.png)

- **Approve** asks "Merge this run into its target branch and close the task?" Nothing happens until you press **Confirm approve**; **Cancel** backs out. After the confirm factory merges the run branch into the base branch, closes the task and removes the worktree. If the merge is refused (a conflict or failing tests), the page shows the reason and the conflicted files and the run stays in review; for a conflict, see **Resolve merge conflicts** below.
- **Send back** opens a box labelled **What should change?**. Write what to fix or change and press **Send** (Ctrl+Enter or Cmd+Enter also sends). The page says "Sent back. The run starts another round." and the implementing agent works from your comment. The comment is required, and it is kept if the request fails.
- **Resolve merge conflicts** appears (on the task page and on the board card) only when the latest merge was refused because of a conflict and the run has no open question. It opens a box labelled **Guidance for combining the two sides (optional)**; press **Start conflict fix** (Ctrl+Enter or Cmd+Enter also starts it). Factory merges the target branch into the run branch and the implementing agent resolves the conflict, using your guidance if you wrote any. The page says "Started a merge conflict fix round." If the conflict is already gone, the run is no longer waiting on one, or a fix is already starting, the page says so, and the text you typed is kept. **Cancel** closes the box without a request.
- **Abort** ends the run after a **Confirm abort** step.

## The runs view

The **Runs** link at the top lists every run of every project (or of the project chosen in the **Project** menu), the active ones first.

![The runs view](images/runs.png)

| Column | Meaning |
| --- | --- |
| Project | The project the run belongs to. |
| Task | The task id and the run number; click it to open the task page. |
| State | Where the run is, in words ("Ready for review", "Plan ready for you", "Blocked"). Rows that wait for you are highlighted. |
| Step | The role of the step that is running now. |
| Elapsed | Time since the run started; it stops counting once the run ends. |
| Cost | What the run's agent steps have cost so far, in dollars. |

## Blocked runs: Abort and Retry

A run becomes blocked when something stopped it that it cannot get past alone: a worktree that could not be set up, a limit on turns, time or budget, a failed step. The task page shows "Blocked because" with the reason, and three buttons:

![A blocked run with its reason and the Abort, Retry and Resume buttons](images/blocked-run.png)

- **Abort** ends the run.
- **Retry** aborts the run and queues a fresh run for the task. The new run appears in the runs view with the next run number.
- **Resume** continues the same run from the step that blocked, in the same worktree. The fields under **Higher limits for the resumed step (optional)** raise the turn, time or budget limit for the resumed step only. A run blocked at the plan or base-sync step cannot be resumed; use Abort or Retry.

None of these buttons asks for a confirmation. The details of each, and when a run blocks, are in [How a task moves through factory](workflow.md), under Blocked runs.

Source: the components in [packages/web/src/components](../packages/web/src/components) (`PlanReview`, `ReplyForm`, `ReviewActions`, `ApproveActions`, `ResolveConflictsAction`, `BlockedActions`, `EvidencePanel`, `DiffView`, `RunsView`, `TaskPage`) and the evidence page in [evidence-page.ts](../packages/core/src/engine/evidence-page.ts).
