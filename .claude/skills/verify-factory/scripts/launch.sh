#!/usr/bin/env bash
# Builds this checkout and starts a scratch factoryd with its own FACTORY_HOME, Backlog.md project and port.
set -euo pipefail
. "$(dirname "$0")/lib.sh"

usage() {
  cat <<USAGE
usage: launch.sh [--no-build] [--evidence-dir DIR]

Builds the checkout (pnpm -r build; skip with --no-build), creates a scratch FACTORY_HOME and a scratch
Backlog.md project ($VF_PROJECT_NAME) under $VF_BASE/runs/<id>, picks a free port in $VF_PORT_MIN-$VF_PORT_MAX,
starts factoryd with 'factory start --detach', and waits until GET /api/projects answers 200 with the bearer
token, lists the project and reports its watcher as running. Writes the run's state to this checkout's state
file, $VF_STATE_FILE
(one per checkout, so parallel tasks do not collide; override with VERIFY_FACTORY_STATE).

Refuses when FACTORY_HOME is set to ~/.factory, when the port is $VF_USER_PORT or busy, or when this checkout's
state file already exists (run cleanup.sh first). Port picking is serialized by a lock under $VF_BASE and skips
ports recorded by other runs. FACTORY_PORT overrides the picked port (still guarded).
Evidence defaults to $VF_BASE/evidence/<id>, outside the scratch root. The build log goes to
$VF_BASE/$VF_LOG_DIR_NAME/<id>-build.log.
USAGE
}

BUILD=1
EVIDENCE_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-build) BUILD=0 ;;
    --evidence-dir) EVIDENCE_ARG="${2:?--evidence-dir needs a path}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done

[ ! -e "$VF_STATE_FILE" ] || vf_die "state file $VF_STATE_FILE exists: an earlier run from this checkout ($VF_REPO) is still recorded. Run $VF_SCRIPTS_DIR/cleanup.sh first (or set VERIFY_FACTORY_STATE to run a second scratch instance from this checkout)"

# The user's own FACTORY_HOME must never be used: a caller-exported FACTORY_HOME is only honoured when it is
# not ~/.factory; otherwise a scratch home is created. An exported value that is not scratch is refused.
if [ "${FACTORY_HOME+set}" = set ]; then vf_guard_home "$FACTORY_HOME"; fi

RUN_ID="$(date +%Y%m%d-%H%M%S)-$$"
ROOT="$VF_BASE/runs/$RUN_ID"
FACTORY_HOME="$ROOT/home"
PROJECT="$ROOT/projects/$VF_PROJECT_NAME"
EVIDENCE_DIR="${EVIDENCE_ARG:-$VF_BASE/evidence/$RUN_ID}"
BUILD_LOG="$VF_BASE/$VF_LOG_DIR_NAME/$RUN_ID-build.log"
PORT=""
PID=""
case "$EVIDENCE_DIR" in "$ROOT"|"$ROOT"/*) vf_die "evidence dir must be outside the scratch root $ROOT" ;; esac
vf_guard_home "$FACTORY_HOME"

if [ "$BUILD" = 1 ]; then
  echo "building $VF_REPO (pnpm -r build)"
  mkdir -p "$(dirname "$BUILD_LOG")"
  (cd "$VF_REPO" && pnpm -r build) >"$BUILD_LOG" 2>&1 || { tail -20 "$BUILD_LOG" >&2; vf_die "build failed (full log $BUILD_LOG)"; }
fi
[ -f "$VF_CLI" ] || vf_die "$VF_CLI is missing; build first"
[ -f "$VF_WEB_DIST" ] || vf_die "$VF_WEB_DIST is missing; the web app is not built"

mkdir -p "$ROOT" "$EVIDENCE_DIR" "$FACTORY_HOME" "$(dirname "$VF_STATE_FILE")"

# Port choice, state file creation and daemon start happen under one lock so that parallel launches get distinct ports.
vf_lock_launch
PORT="${FACTORY_PORT:-$(vf_pick_port)}"
vf_guard_port "$PORT"

write_state() {
  cat >"$VF_STATE_FILE" <<STATE
RUN_ID='$RUN_ID'
ROOT='$ROOT'
FACTORY_HOME='$FACTORY_HOME'
PROJECT='$PROJECT'
PORT='$PORT'
PID='$PID'
EVIDENCE_DIR='$EVIDENCE_DIR'
STATE
}
# Recorded before anything starts so that cleanup.sh can undo a failed launch. noclobber makes a second launch from this checkout fail.
( set -C; write_state ) 2>/dev/null || vf_die "state file $VF_STATE_FILE appeared during launch: another launch from this checkout is running. Run cleanup.sh first"

fail_launch() {
  echo "launch failed: $*" >&2
  [ ! -d "$FACTORY_HOME/logs" ] || cp -R "$FACTORY_HOME/logs" "$EVIDENCE_DIR/launch-failure-logs" 2>/dev/null
  [ ! -f "$ROOT/project-setup.log" ] || cp "$ROOT/project-setup.log" "$EVIDENCE_DIR/" 2>/dev/null
  "$VF_SCRIPTS_DIR/cleanup.sh" >&2 || true
  exit 1
}

# Scratch Backlog.md project: a git repo on main with factory.yml and seed tasks.
"$VF_SCRIPTS_DIR/seed-project.sh" "$PROJECT" >"$ROOT/project-setup.log" 2>&1 || { cat "$ROOT/project-setup.log" >&2; fail_launch "scratch project setup"; }

cat >"$FACTORY_HOME/config.yml" <<YML
projects: [ $PROJECT ]
webPort: $PORT
concurrencyLimit: 3
models: { implement: $VF_AGENT_MODEL, review: $VF_REVIEW_MODEL }
budgets: { perRunUsd: $VF_PER_RUN_USD, perStepTurns: $VF_PER_STEP_TURNS, perStepMinutes: $VF_PER_STEP_MINUTES }
YML

# factoryd only logs a warning for an invalid config.yml and then binds the default port (the user's 4747), so
# validate the config first; 'projects list' loads it and exits non-zero with the errors.
CONFIG_OUT="$(vf_factory projects list 2>&1)" || { echo "$CONFIG_OUT" >&2; fail_launch "scratch config.yml is invalid: $CONFIG_OUT"; }

vf_guard_port "$PORT"
START_OUT="$(FACTORY_HOME="$FACTORY_HOME" node "$VF_CLI" start --detach 2>&1)" || { echo "$START_OUT" >&2; fail_launch "factory start --detach"; }
echo "$START_OUT"
PID="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).pid))' "$FACTORY_HOME/factoryd.json")"
write_state
vf_unlock_launch

# The daemon must be on the scratch port; anything else means it fell back to a default.
ACTUAL_PORT="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).port))' "$FACTORY_HOME/factoryd.json" 2>/dev/null || true)"
[ "$ACTUAL_PORT" = "$PORT" ] || fail_launch "factoryd is on port '${ACTUAL_PORT}', not the scratch port $PORT"

# Ready means: the API answers 200 with the token and lists the scratch project with its watcher running.
READY_JS='const r=JSON.parse(require("fs").readFileSync(0,"utf8"));const p=r.projects.find(x=>x.slug===process.argv[1]);process.exit(p&&p.enabled&&p.watcher==="running"?0:1)'
deadline=$(( $(date +%s) + VF_READY_TIMEOUT_S ))
while :; do
  if body="$(vf_api /api/projects 2>/dev/null)" && echo "$body" | node -e "$READY_JS" "$VF_PROJECT_NAME"; then break; fi
  if grep -qs "config.yml is invalid" "$FACTORY_HOME"/logs/* 2>/dev/null; then fail_launch "factoryd reports config.yml is invalid; see $FACTORY_HOME/logs/"; fi
  [ "$(date +%s)" -lt "$deadline" ] || fail_launch "not ready after ${VF_READY_TIMEOUT_S}s (GET /api/projects with the project listed and watcher running); see $FACTORY_HOME/logs/"
  sleep 1
done

echo "ready: pid $PID, port $PORT"
echo "state:    $VF_STATE_FILE"
echo "          VERIFY_FACTORY_STATE='$VF_STATE_FILE'   (export this when running the scripts from another directory)"
echo "home:     $FACTORY_HOME"
echo "project:  $PROJECT"
echo "evidence: $EVIDENCE_DIR"
