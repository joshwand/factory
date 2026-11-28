# Product context

Factory is a local software factory. It watches the Backlog.md folders of several
projects, and when the user hands a task to it (assignee `@factory`, status
"ready"), it drives Claude Code sessions through implementation, adversarial
review, fixes and verification in an isolated git worktree. The result waits in a
local web app where the user reads the diff, review findings and evidence, then
approves (factory merges) or sends it back with comments.

It is a companion to vsagent (`../vsagent`), the user's VS Code extension for agent
sessions. Factory's sessions appear in vsagent under their project because they are
ordinary Claude Code sessions whose cwd is a linked worktree of that project.

Factory measures itself: time, turns, tokens and cost per step, stamped with the
factory version, so improvements to the factory can be judged on those numbers.

This is a proof of concept on the user's machine using Claude Code CLI
authentication. Remote or GitHub-hosted operation may come later.
