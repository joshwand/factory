#!/bin/sh
# Exports the rows the mockup needs for one run from factoryd's state database, read-only.
# Usage: export-run.sh <run id> > run-<id>.json
set -e
RUN="$1"
DB="file:$HOME/.factory/state.db?mode=ro"
q() { out=$(sqlite3 -readonly -json "$DB" "$1"); [ -n "$out" ] && printf "%s" "$out" || printf "[]"; }
printf '{"run":'; q "select r.id, r.task_id as taskId, r.state, r.round, r.created_at as createdAt from runs r where r.id=$RUN" | sed 's/^\[//;s/\]$//'
printf ',"steps":'; q "select id, ordinal, round, role, state, started_at as startedAt, ended_at as endedAt, model, session_id as sessionId, turns, duration_ms as durationMs, cost_usd as costUsd, exit_subtype as exitSubtype, error, auth_source as authSource, resume_id as resumeId, case when role='review' then json_extract(output,'\$.blocking') end as blocking, case when role='review' then json_extract(output,'\$.summary') end as reviewSummary, case when role='merge' then json_extract(output,'\$.status') end as mergeStatus, case when role='merge' then json_extract(output,'\$.reason') end as mergeReason, case when role='merge' then json_extract(output,'\$.detail') end as mergeDetail from steps where run_id=$RUN order by ordinal"
printf ',"decisions":'; q "select id, kind, comment, at from decisions where run_id=$RUN order by at"
printf ',"questions":'; q "select id, step_id as stepId, question, asked_at as askedAt, reply, replied_at as repliedAt from questions where step_id in (select id from steps where run_id=$RUN)"
printf ',"resumes":'; q "select * from resumes where run_id=$RUN"
printf ',"events":'; q "select id, kind, at, payload from events where json_extract(payload,'\$.runId')=$RUN and kind not in ('run.verifyBaseline','run.planStarted') order by id"
printf '}\n'
