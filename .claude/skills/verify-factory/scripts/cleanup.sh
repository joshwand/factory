#!/usr/bin/env bash
# Stops the factoryd that launch.sh started and removes the scratch run. Never touches the evidence folder.
set -uo pipefail
. "$(dirname "$0")/lib.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<USAGE
usage: cleanup.sh

Reads $VF_STATE_FILE (override with VERIFY_FACTORY_STATE). If the recorded pid is alive and is the factoryd of
the scratch FACTORY_HOME, runs 'factory stop' with that FACTORY_HOME and, only if that fails, sends SIGTERM to
that one pid. Any 'factory restart' process started for the scratch home is stopped first. A factoryd with a different pid is never signalled. Then removes the scratch root (home,
project, worktrees) and the state file. The evidence folder is left intact. Safe to run twice.
USAGE
  exit 0
fi

[ -f "$VF_STATE_FILE" ] || { echo "cleanup: no state file at $VF_STATE_FILE; nothing to clean"; exit 0; }
vf_load_state
RC=0

# The scratch root must sit under the scratch base and must not hold the evidence folder.
case "$ROOT" in "$VF_BASE"/runs/*) ;; *) vf_die "scratch root $ROOT is not under $VF_BASE/runs; refusing to remove anything" ;; esac
case "$EVIDENCE_DIR" in "$ROOT"|"$ROOT"/*) vf_die "evidence dir $EVIDENCE_DIR is inside the scratch root; refusing" ;; esac

# Returns 0 when the pid is a live factoryd whose factoryd.json (in the scratch home) names the same pid.
is_ours() {
  [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null || return 1
  local json_pid
  json_pid="$(node -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).pid))}catch{}' "$FACTORY_HOME/factoryd.json" 2>/dev/null)"
  [ "$json_pid" = "$PID" ]
}

# A 'factory restart' still waiting for work would otherwise outlive the scratch run and start a factoryd in a deleted home.
for rpid in $(vf_restart_pids); do
  echo "stopping pending 'factory restart' pid $rpid"
  kill -TERM "$rpid" 2>/dev/null || true
done

if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
  if is_ours; then
    echo "stopping factoryd pid $PID (FACTORY_HOME=$FACTORY_HOME)"
    vf_factory stop || true
    deadline=$(( $(date +%s) + VF_STOP_TIMEOUT_S ))
    while kill -0 "$PID" 2>/dev/null && [ "$(date +%s)" -lt "$deadline" ]; do sleep 0.5; done
    if kill -0 "$PID" 2>/dev/null; then
      echo "factory stop did not end pid $PID; sending SIGTERM to that pid only"
      kill -TERM "$PID" 2>/dev/null || true
      sleep 2
      if kill -0 "$PID" 2>/dev/null; then echo "pid $PID is still running" >&2; RC=1; fi
    fi
  else
    echo "pid $PID is alive but is not the factoryd of $FACTORY_HOME (factoryd.json names another pid); leaving it running" >&2
    RC=1
  fi
fi

if [ "$RC" -eq 0 ]; then
  rm -rf "$ROOT" "$VF_STATE_FILE"
  echo "removed scratch root $ROOT"
  echo "evidence kept at $EVIDENCE_DIR"
else
  echo "scratch root $ROOT kept because factoryd could not be stopped safely" >&2
fi
exit "$RC"
