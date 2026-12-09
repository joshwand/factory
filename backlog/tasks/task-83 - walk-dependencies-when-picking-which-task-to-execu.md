---
id: TASK-83
title: walk dependencies when picking which task to execute
status: To Do
assignee: []
created_date: '2026-12-09 16:18'
updated_date: '2026-12-09 16:18'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
i should be able to dump a whole bunch of tasks to factory, and it should look at the blocks/blocking and prioritize the longest dependency chain first, and only pick items whose dependencies have been completed.

for now it's ok to make this somewhat dependent on backlog.md structure; but plan the interface such that it can be made part of an adapter to a future arbirtrary swappable per-project task store.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
<!-- AC:END -->
