#!/usr/bin/env bash
# Shared constants and helpers for the verify-factory scripts. Source it; it is not run directly.

# --- Constants -------------------------------------------------------------
VF_BASE="${VERIFY_FACTORY_BASE:-/tmp/verify-factory}"      # scratch runs, evidence and the state file live under here
VF_STATE_FILE="${VERIFY_FACTORY_STATE:-$VF_BASE/current.env}"
VF_PORT_MIN=4800                                           # scratch ports are picked from this range
VF_PORT_MAX=4999
VF_USER_PORT=4747                                          # the user's own factoryd; never used
VF_READY_TIMEOUT_S=60                                      # how long launch waits for the API to be ready
VF_STOP_TIMEOUT_S=20                                       # how long cleanup waits for factoryd to exit
VF_RESTART_WAIT_TIMEOUT="30s"                              # wait limit added to 'factory restart' when neither --now nor --wait-timeout is given
VF_PROJECT_NAME="vf-demo"                                  # slug of the scratch project (its directory name)
VF_STATUSES='["To Do", "Up Next", "In Progress", "Pending Review", "Done"]'
VF_AGENT_MODEL="claude-haiku-4-5"                          # implement model (and plan and verify, which default to it); Haiku keeps scratch runs cheap
# Review model: the same Haiku under its dated ID. The config check compares names as text, so the review model
# must differ from the implement model in spelling only; both roles stay cheap.
VF_REVIEW_MODEL="claude-haiku-4-5-20251001"
VF_PER_RUN_USD=0.5                                         # scratch project budget caps; keep agent spend small
VF_PER_STEP_TURNS=30                                       # Haiku hit 12 turns on 3 of 5 TASK-64 runs
VF_PER_STEP_MINUTES=5

# --- Environment -----------------------------------------------------------
VF_SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VF_REPO="$(git -C "$VF_SCRIPTS_DIR" rev-parse --show-toplevel)"
VF_CLI="$VF_REPO/packages/daemon/dist/cli.js"
VF_WEB_DIST="${VERIFY_FACTORY_WEB_DIST:-$VF_REPO/packages/web/dist/index.html}"   # override only to test doctor

# Node is managed by asdf and its shims are not always on PATH.
if ! command -v node >/dev/null 2>&1; then export PATH="$HOME/.asdf/shims:$PATH"; fi

vf_die() { echo "verify-factory: $*" >&2; exit 1; }

# True when something listens on the TCP port.
vf_port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# Pid listening on the port, empty when none.
vf_port_owner() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null | head -n1; }

# Fails unless FACTORY_HOME is set, and is not the user's real home (~/.factory).
vf_guard_home() {
  [ -n "${1:-}" ] || vf_die "FACTORY_HOME is unset; refusing to touch the default ~/.factory"
  local real_default resolved
  real_default="$(cd "$HOME" && pwd -P)/.factory"
  if [ -d "$1" ]; then resolved="$(cd "$1" && pwd -P)"; else resolved="$(cd "$(dirname "$1")" 2>/dev/null && pwd -P || dirname "$1")/$(basename "$1")"; fi
  [ "$resolved" != "$real_default" ] || vf_die "FACTORY_HOME resolves to $real_default, the user's own instance; refusing"
}

# Fails when the port is the user's or already in use.
vf_guard_port() {
  [ "$1" != "$VF_USER_PORT" ] || vf_die "port $VF_USER_PORT belongs to the user's factoryd; refusing"
  ! vf_port_busy "$1" || vf_die "port $1 is already in use; refusing"
}

# Picks a free port in the scratch range.
vf_pick_port() {
  local p tries=0
  while [ $tries -lt 200 ]; do
    p=$(( VF_PORT_MIN + RANDOM % (VF_PORT_MAX - VF_PORT_MIN + 1) ))
    if [ "$p" != "$VF_USER_PORT" ] && ! vf_port_busy "$p"; then echo "$p"; return 0; fi
    tries=$((tries + 1))
  done
  vf_die "no free port in $VF_PORT_MIN-$VF_PORT_MAX"
}

# Reads the recorded run (RUN_ID, ROOT, FACTORY_HOME, PROJECT, PORT, PID, EVIDENCE_DIR) from the state file.
vf_load_state() {
  [ -f "$VF_STATE_FILE" ] || vf_die "no state file at $VF_STATE_FILE; run launch.sh first"
  # shellcheck disable=SC1090
  . "$VF_STATE_FILE"
  : "${RUN_ID:?}" "${ROOT:?}" "${FACTORY_HOME:?}" "${PROJECT:?}" "${PORT:?}" "${EVIDENCE_DIR:?}"
  vf_guard_home "$FACTORY_HOME"
  [ "$PORT" != "$VF_USER_PORT" ] || vf_die "state file names port $VF_USER_PORT, the user's factoryd; refusing"
}

# Token from the scratch home's factoryd.json.
vf_token() { node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).token||""))' "$FACTORY_HOME/factoryd.json" 2>/dev/null; }

# The factory CLI bound to the scratch home.
# A bare 'restart' gets a short --wait-timeout: the default is 30 minutes, long enough for a background shell to outlive the demo.
vf_factory() {
  local extra=()
  if [ "${1:-}" = "restart" ]; then
    case " $* " in *" --now "*|*" --wait-timeout"*) ;; *) extra=(--wait-timeout "$VF_RESTART_WAIT_TIMEOUT") ;; esac
  fi
  FACTORY_HOME="$FACTORY_HOME" node "$VF_CLI" "$@" ${extra[@]+"${extra[@]}"}
}

# Pids of 'factory restart' processes started for this scratch home (a restart waiting for work stays alive for up to 30 minutes).
vf_restart_pids() {
  local pid
  for pid in $(pgrep -f "$VF_CLI restart" 2>/dev/null); do
    [ "$pid" != "$$" ] || continue
    ps eww -p "$pid" 2>/dev/null | grep -qF "FACTORY_HOME=$FACTORY_HOME " && echo "$pid"
  done
}

# GET http://127.0.0.1:$PORT$1 with the bearer token; prints the body, returns non-zero on non-200.
vf_api() { curl -fsS -H "Authorization: Bearer $(vf_token)" "http://127.0.0.1:$PORT$1"; }
