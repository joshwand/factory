---
id: DRAFT-1
title: >-
  Plan step should be able to run commands to settle a question, behind a
  factory.yml setting
status: Draft
assignee: []
created_date: '2026-12-20T06:19:05Z'
labels: []
dependencies:
  - TASK-128
priority: low
type: enhancement
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The plan step has read-only tools. TASK-128 asks Plan to settle as many questions as it can from the code before Spec Review, and some questions need a command to settle: whether a test passes on the base, what the running app does today, what a CLI prints. Today Plan has to raise those as assumptions or leave them to Implement. The operator wants Plan to be able to run things, and suggested a per-project factory.yml setting to control it, since running commands in the plan step costs time and money and some projects will not want it. Open points for whoever picks this up: what the setting allows (tests only, a scratch app, any command), its default, and how Plan keeps the worktree unchanged.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A factory.yml setting controls whether the plan step may run commands; with it off, Plan stays read-only as it is today.
- [ ] #2 With the setting on, Plan can run the project tests and the repo verification recipes to settle a question, and its list of what it checked names each command and what the result settled.
- [ ] #3 A plan step that ran commands leaves the worktree with no changes for Implement to inherit.
- [ ] #4 The factory.yml reference documents the setting and its default.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
