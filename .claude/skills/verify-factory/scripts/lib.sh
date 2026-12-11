#!/usr/bin/env bash
# Shared constants and helpers for the verify-factory scripts. Source it; it is not run directly.

# --- Constants -------------------------------------------------------------
VF_BASE="${VERIFY_FACTORY_BASE:-/tmp/verify-factory}"      # scratch runs, evidence and the state file live under here
VF_STATE_DIR_NAME="state"                                  # per-checkout state files live in $VF_BASE/$VF_STATE_DIR_NAME
VF_LOCK_DIR_NAME="locks"                                   # launch lock lives in $VF_BASE/$VF_LOCK_DIR_NAME
VF_LOCK_TIMEOUT_S=120                                      # how long a launch waits for another launch's lock
VF_LOG_DIR_NAME="logs"                                     # per-run build logs live in $VF_BASE/$VF_LOG_DIR_NAME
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

# Short key for this checkout: its directory name plus a checksum of its absolute path, so each worktree has its own state file.
vf_checkout_key() {
  local name sum
  name="$(basename "$VF_REPO" | tr -c 'A-Za-z0-9._-\n' '_')"
  sum="$(printf '%s' "$VF_REPO" | cksum | cut -d' ' -f1)"
  echo "$name-$sum"
}
VF_STATE_FILE="${VERIFY_FACTORY_STATE:-$VF_BASE/$VF_STATE_DIR_NAME/$(vf_checkout_key).env}"
VF_LOCK_FILE="$VF_BASE/$VF_LOCK_DIR_NAME/launch.lock"   # symlink to the holder's pid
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

# Ports recorded in the state files of other runs (launched but possibly not yet listening), one per line.
vf_recorded_ports() {
  local f
  for f in "$VF_BASE/$VF_STATE_DIR_NAME"/*.env; do
    [ -f "$f" ] || continue
    sed -n "s/^PORT='\([0-9]*\)'$/\1/p" "$f"
  done
}

# Takes the launch lock and releases it on exit. Call once per launch.
# The lock is a symlink whose target is the holder's pid, so creating it records the owner in one atomic step.
# A lock whose holder is dead (killed without running its EXIT trap) is stale and is broken automatically.
vf_lock_launch() {
  mkdir -p "$(dirname "$VF_LOCK_FILE")"
  local deadline=$(( $(date +%s) + VF_LOCK_TIMEOUT_S )) holder
  until ln -s "$$" "$VF_LOCK_FILE" 2>/dev/null; do
    holder="$(readlink "$VF_LOCK_FILE" 2>/dev/null || true)"
    if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
      vf_break_stale_lock "$holder"
      continue
    fi
    [ "$(date +%s)" -lt "$deadline" ] || vf_die "launch lock $VF_LOCK_FILE is held by running pid ${holder:-unknown} and did not clear within ${VF_LOCK_TIMEOUT_S}s"
    sleep 0.2
  done
  VF_LOCK_HELD=1
  trap vf_unlock_launch EXIT
}

# Removes the lock held by dead pid $1. The lock is first renamed to a name only this process uses, so of several
# waiters only one removes it; if the renamed lock turns out to name a different pid it is put back.
vf_break_stale_lock() {
  local tmp="$VF_LOCK_FILE.stale.$$" moved
  mv "$VF_LOCK_FILE" "$tmp" 2>/dev/null || return 0
  moved="$(readlink "$tmp" 2>/dev/null || true)"
  if [ "$moved" = "$1" ]; then
    echo "verify-factory: removed stale launch lock held by dead pid $1" >&2
    rm -f "$tmp"
  else
    ln -s "$moved" "$VF_LOCK_FILE" 2>/dev/null || true
    rm -f "$tmp"
  fi
}

vf_unlock_launch() {
  if [ "${VF_LOCK_HELD:-}" = 1 ]; then
    [ "$(readlink "$VF_LOCK_FILE" 2>/dev/null)" != "$$" ] || rm -f "$VF_LOCK_FILE"
    VF_LOCK_HELD=""
  fi
}

# Picks a free port in the scratch range that no other recorded run uses.
vf_pick_port() {
  local p tries=0 taken
  taken="$(vf_recorded_ports)"
  while [ $tries -lt 200 ]; do
    p=$(( VF_PORT_MIN + RANDOM % (VF_PORT_MAX - VF_PORT_MIN + 1) ))
    if [ "$p" != "$VF_USER_PORT" ] && ! vf_port_busy "$p" && ! printf '%s\n' "$taken" | grep -qx "$p"; then echo "$p"; return 0; fi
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
