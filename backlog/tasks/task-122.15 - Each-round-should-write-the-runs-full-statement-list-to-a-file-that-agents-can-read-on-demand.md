---
id: TASK-122.15
title: >-
  Each round should write the run's full statement list to a file that agents
  can read on demand
status: To Do
assignee: []
created_date: '2026-12-14T01:51:06Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.3
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 120500
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From round 2 the prompts list only the run's open problems and choices and the operator's statements (TASK-122.3), which keeps them short. Two things are lost. An agent that needs earlier context, such as a closed problem or an earlier verdict, has nowhere to find it. And the design lets a 'not addressed' verdict reopen a closed problem when a later round undoes a fix, but the reviewer is never given a closed problem's id, so it can only raise a new problem and the history is lost. The user chose a file of the whole run's statements over a lookup command (2026-12-13) because it is the least work and reaches both the Claude and the Codex runner. The user also wants to know whether agents read it without need or read far more than they use, in which case a targeted lookup or search would replace it. See 'Threads', build step 2 and open point 4 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each round, before its steps start, factory writes a file in the run's evidence folder holding every statement of the run so far, closed and replaced ones included, each with its id, kind, author, round, title, body, status and what it replies to or replaces
- [ ] #2 The verify, review and fix prompts give the file's path, say what it holds, and tell the agent to read it only when the statements listed in the prompt are not enough
- [ ] #3 The review and verify prompts tell the agent to answer a closed problem that a later change has undone with a not addressed verdict on its id, and not to raise it as a new problem
- [ ] #4 Factory accepts a reference to any statement id of the same run, checked against the statements table and never against the file, and still rejects an id that is not in the run
- [ ] #5 Agents run through the Claude runner and through the Codex runner can both read the file
- [ ] #6 Tests cover the file's content after a problem closes and after one reopens, and a reopen by an id that was not listed in the prompt; a live run in a scratch factoryd shows a reviewer reopening a closed problem by id
- [ ] #7 The task notes record, for the live run, which steps read the file, how many tool calls that took and roughly how many tokens, so the user can judge whether a targeted lookup is needed
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
