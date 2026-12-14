
<!-- BACKLOG.MD GUIDELINES START -->
<!-- backlog.md-instructions-version: 1.57.4 -->
<CRITICAL_INSTRUCTION>

## Backlog.md Workflow

This project uses Backlog.md for task and project management.

**At the beginning of each conversation in this project, run `backlog instructions overview` before answering or taking action. Re-read it only if you have not read it yet in the current conversation.**

Use the overview to decide whether to search, read, create, or update Backlog tasks.

Before task lifecycle actions, read the matching detailed guide:
- `backlog instructions task-creation` before creating or splitting tasks
- `backlog instructions task-execution` before planning, changing status or assignee, adding a plan or implementation notes, or implementing task work
- `backlog instructions task-finalization` before checking acceptance criteria, writing final summaries, or moving tasks to terminal statuses

Use `backlog <command> --help` before running unfamiliar commands. Help shows options, fields, and examples.

Do not edit Backlog task, draft, document, decision, or milestone markdown files directly. Use the `backlog` CLI so metadata, relationships, and history stay consistent.

</CRITICAL_INSTRUCTION>
<!-- BACKLOG.MD GUIDELINES END -->

When writing tasks (and especially task titles), use "should" phrasing rather than present tense declarations, e.g. "agent should do X" not "agent does X". Such phrasing should be reserved for  escribing bugs--a reader seeing "agent does X" doesn't know if it's describing a bug or a feature.

**WaitLoopsNeedExitConditions**: when doing things like `for i in $(seq 1 32); do sleep 15; run_some_check.sh` always make sure that once the check condition is satisfied, you exit the loop early rather than continuing to the end of the loop.

**DesignsAreTheRecord**: a design decision should be recorded in its design document under
`_memory/knowledgeBase/designs/`, with the rejected alternatives in the same document. Do not
create a Backlog decision record next to a design, because the two copies drift apart. The
existing records in `backlog/decisions/` are dated history that points to the designs.

# Project context

Read `_memory/basicTruths/` before other exploration. The design is
`_memory/knowledgeBase/designs/factory-design.md`; reference notes on vsagent,
Backlog.md and the existing manual workflow are in `_memory/knowledgeBase/reference/`.
Node is managed by asdf: prefix shell commands with `export PATH="$HOME/.asdf/shims:$PATH"`.

For screenshots and checks of the web app, use headless Playwright in its own browser
process. Do not use chrome-devtools MCP or any tool that attaches to the user's running
Chrome unless the user asks for that browser.
