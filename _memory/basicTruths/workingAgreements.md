# Working agreements

Rules for agents working on this repo by hand (not factory runs). Added by the user,
2026-11-29.

## Review record in the task

Every task's work ends with a review record in the Backlog task's implementation
notes, written with the `backlog` CLI, before anything is reported in chat. The
chat reply summarizes and points to the task; it is not the record.

The record follows the review order in design section 8.2
(`_memory/knowledgeBase/designs/factory-design.md`), so the user can check the work
against the requirements in one pass:

1. Branch and commits, and whether they are merged.
2. What changed from the user's side (commands, behavior, config, files they will
   see).
3. Evidence per acceptance criterion and per Definition of Done item, each by
   number: the test names that cover it, live-check output excerpts, and what is
   not verified.
4. Changes nobody asked for.
5. Deviations from the task and open questions.
6. Review done (who reviewed, what was acted on and what was not, and why).
7. Open items.

Read `backlog instructions task-finalization` as soon as the work looks complete,
not only before checking criteria. Leave acceptance criteria unchecked for the user
unless they say otherwise, and keep the record current as work continues (append
later verification instead of reporting it only in chat).
