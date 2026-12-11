#!/usr/bin/env bash
# Stops the factoryd that launch.sh started and removes the scratch run. Never touches the evidence folder.
set -uo pipefail
. "$(dirname "$0")/lib.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<USAGE
usage: cleanup.sh

Reads this checkout's state file, $VF_STATE_FILE (override with VERIFY_FACTORY_STATE). Only that run is touched: other
checkouts' runs, state files and the launch lock are left alone. Any 'factory restart' process started for the scratch
home is stopped first. Then the factoryd that factoryd.json in the scratch FACTORY_HOME names (after a restart this
is not the pid recorded at launch) is stopped with 'factory stop' and, only if that fails, SIGTERM to that one pid;
the exit status is 1 when it is still running. A launch-time pid that is alive but not named by factoryd.json is never signalled. Then removes the scratch root (home,
project, worktrees) and the state file. The evidence folder is left intact. Safe to run twice.
USAGE
  exit 0
fi

[ -f "$VF_STATE_FILE" ] || { echo "cleanup: no state file at $VF_STATE_FILE; nothing to clean"; exit 0; }
vf_load_state
RC=0

# The scratch root must sit under the scratch base and must not hold the evidence folder.
case "$ROOT" in "$VF_BASE"/runs/*) ;; *) vf_die "scratch root $ROOT is not under $VF_BASE/runs; refusing to remove anything" ;; esac
[ "$ROOT" = "$VF_BASE/runs/$RUN_ID" ] || vf_die "scratch root $ROOT does not match run id $RUN_ID in $VF_STATE_FILE; refusing to remove anything"
case "$EVIDENCE_DIR" in "$ROOT"|"$ROOT"/*) vf_die "evidence dir $EVIDENCE_DIR is inside the scratch root; refusing" ;; esac

# A 'factory restart' still waiting for work would otherwise outlive the scratch run and start a factoryd in a deleted home.
for rpid in $(vf_restart_pids); do
  echo "stopping pending 'factory restart' pid $rpid"
  kill -TERM "$rpid" 2>/dev/null || true
done

# The factoryd that owns the scratch home now: factoryd.json names it. After a completed 'factory restart' (or one killed
# after it started the new instance) this is a different pid from the one recorded at launch.
sleep 1
CUR_PID="$(node -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).pid||""))}catch{}' "$FACTORY_HOME/factoryd.json" 2>/dev/null)"

if [ -n "$CUR_PID" ] && kill -0 "$CUR_PID" 2>/dev/null; then
  echo "stopping factoryd pid $CUR_PID (FACTORY_HOME=$FACTORY_HOME)"
  vf_factory stop || true
  deadline=$(( $(date +%s) + VF_STOP_TIMEOUT_S ))
  while kill -0 "$CUR_PID" 2>/dev/null && [ "$(date +%s)" -lt "$deadline" ]; do sleep 0.5; done
  if kill -0 "$CUR_PID" 2>/dev/null; then
    echo "factory stop did not end pid $CUR_PID; sending SIGTERM to that pid only"
    kill -TERM "$CUR_PID" 2>/dev/null || true
    sleep 2
    if kill -0 "$CUR_PID" 2>/dev/null; then echo "pid $CUR_PID is still running" >&2; RC=1; fi
  fi
fi

# The pid recorded at launch, when it is still alive but the scratch home does not name it, is not ours to stop.
if [ -n "$PID" ] && [ "$PID" != "$CUR_PID" ] && kill -0 "$PID" 2>/dev/null; then
  echo "pid $PID is alive but is not the factoryd of $FACTORY_HOME (factoryd.json names another pid); leaving it running" >&2
  RC=1
fi

if [ "$RC" -eq 0 ]; then
  rm -rf "$ROOT" "$VF_STATE_FILE"
  echo "removed scratch root $ROOT"
  echo "evidence kept at $EVIDENCE_DIR"
else
  echo "scratch root $ROOT kept because factoryd could not be stopped safely" >&2
fi
exit "$RC"
