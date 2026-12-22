#!/usr/bin/env bash
# Regenerates every docs image from the recorded fixture in a scratch factoryd. Spends nothing: no agent runs.
set -uo pipefail
# This run keeps its own state file, so cleanup at exit only ever touches the instance this script started and never
# another verify-factory session of the same checkout (launch.sh refuses when that session's state file exists).
if [ "${VERIFY_FACTORY_STATE+set}" != set ] || [ -e "$VERIFY_FACTORY_STATE" ]; then
  STATE_TMP="$(mktemp -d)"
  export VERIFY_FACTORY_STATE="$STATE_TMP/state.env"
fi
. "$(dirname "$0")/lib.sh"

DEFAULT_FIXTURE_DIR="$VF_REPO/.claude/skills/verify-factory/fixtures/docs"
DEFAULT_IMAGES_DIR="$VF_REPO/docs/images"
FIXTURE_CLI="$VF_REPO/packages/daemon/dist/fixture-cli.js"
PROJECT_ARCHIVE="project.tar.gz"
IMAGE_NAMES="signed-out board task-page plan-review operator-question evidence-page diff review-actions runs blocked-run"

usage() {
  cat <<USAGE
usage: screenshots.sh [--no-build] [--fixture DIR] [--images DIR]

Writes $IMAGE_NAMES (as .png) into --images (default $DEFAULT_IMAGES_DIR).
Order: launch.sh (scratch home, project and port), stop that daemon, put the recorded project and runs from --fixture
(default $DEFAULT_FIXTURE_DIR) into the scratch home, start the daemon again, doctor.sh, drive.py journey docs-screenshots,
move the PNGs into --images, cleanup.sh. Cleanup runs on failure too, and --images is only written after every page
succeeded, so a failed run leaves the old images alone.

Never touches ~/.factory or port $VF_USER_PORT: an exported FACTORY_HOME of ~/.factory or a FACTORY_PORT of $VF_USER_PORT is refused
before anything starts. Costs \$0: the fixture is replayed, nothing calls an agent. --no-build skips pnpm -r build when the build
is current. Record a new fixture with record-fixture.sh (spends about \$0.5 to \$0.8).
USAGE
}

BUILD_ARG=""
FIXTURE_DIR="$DEFAULT_FIXTURE_DIR"
IMAGES_DIR="$DEFAULT_IMAGES_DIR"
while [ $# -gt 0 ]; do
  case "$1" in
    --no-build) BUILD_ARG="--no-build" ;;
    --fixture) FIXTURE_DIR="${2:?--fixture needs a path}"; shift ;;
    --images) IMAGES_DIR="${2:?--images needs a path}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
  shift
done

# Refuse the user's instance before doing anything else.
if [ "${FACTORY_HOME+set}" = set ]; then vf_guard_home "$FACTORY_HOME"; fi
[ "${FACTORY_PORT:-}" != "$VF_USER_PORT" ] || vf_die "FACTORY_PORT is $VF_USER_PORT, the user's factoryd; refusing"
[ -f "$FIXTURE_DIR/rows.json" ] && [ -f "$FIXTURE_DIR/$PROJECT_ARCHIVE" ] || vf_die "no fixture in $FIXTURE_DIR (rows.json and $PROJECT_ARCHIVE); record one with record-fixture.sh"
command -v python3 >/dev/null && python3 -c "import playwright" 2>/dev/null || vf_die "python3 with the playwright package is needed (pip install playwright; playwright install chromium)"

TMP_IMAGES="$(mktemp -d)"
EVIDENCE="$(mktemp -d)"
cleanup_all() {
  "$VF_SCRIPTS_DIR/cleanup.sh" >&2
  rm -rf "$TMP_IMAGES" "${STATE_TMP:-}"
  echo "launch and drive logs kept in $EVIDENCE"
}
trap cleanup_all EXIT
fail() { echo "screenshots: $*" >&2; exit 1; }

# 1. Scratch home, project and port. launch.sh takes its own guards (home, port).
"$VF_SCRIPTS_DIR/launch.sh" ${BUILD_ARG:+"$BUILD_ARG"} --evidence-dir "$EVIDENCE/launch" || fail "launch failed"
vf_load_state

# 2. Stop that daemon; the recorded runs go in while nothing runs on the home.
vf_factory stop >/dev/null || fail "could not stop the scratch factoryd"
deadline=$(( $(date +%s) + VF_STOP_TIMEOUT_S ))
while kill -0 "$PID" 2>/dev/null && [ "$(date +%s)" -lt "$deadline" ]; do sleep 0.5; done
! kill -0 "$PID" 2>/dev/null || fail "the scratch factoryd (pid $PID) did not stop"

# 3. The recorded project replaces the seed project at the same path, then its runs go into the store.
case "$PROJECT" in "$ROOT"/projects/*) ;; *) fail "project $PROJECT is not under the scratch root; refusing to replace it" ;; esac
rm -rf "$PROJECT" && mkdir -p "$PROJECT" && tar -xzf "$FIXTURE_DIR/$PROJECT_ARCHIVE" -C "$PROJECT" || fail "could not unpack the recorded project"
git -C "$PROJECT" worktree prune
LOAD_OUT="$(FACTORY_HOME="$FACTORY_HOME" node "$FIXTURE_CLI" load --home "$FACTORY_HOME" --project "$PROJECT" --fixture "$FIXTURE_DIR")" || fail "loading the fixture failed"
echo "fixture loaded: $LOAD_OUT"

# 4. Start again from the loaded state; cleanup.sh must stop this pid.
vf_guard_port "$PORT"
FACTORY_HOME="$FACTORY_HOME" node "$VF_CLI" start --detach >/dev/null || fail "factory start --detach failed"
NEW_PID="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).pid))' "$FACTORY_HOME/factoryd.json")"
sed -i.bak "s/^PID='.*'$/PID='$NEW_PID'/" "$VF_STATE_FILE" && rm -f "$VF_STATE_FILE.bak"
deadline=$(( $(date +%s) + VF_READY_TIMEOUT_S ))
until "$VF_SCRIPTS_DIR/doctor.sh" >"$EVIDENCE/doctor.log" 2>&1; do
  [ "$(date +%s)" -lt "$deadline" ] || { cat "$EVIDENCE/doctor.log" >&2; fail "doctor still failing ${VF_READY_TIMEOUT_S}s after the restart"; }
  sleep 1
done

# 5. Drive the pages into a temp folder.
python3 "$VF_SCRIPTS_DIR/drive.py" --evidence-dir "$EVIDENCE/drive" journey docs-screenshots --out "$TMP_IMAGES" --fixture "$FIXTURE_DIR" || fail "driving the pages failed; $IMAGES_DIR is unchanged"
for name in $IMAGE_NAMES; do [ -s "$TMP_IMAGES/$name.png" ] || fail "$name.png was not written; $IMAGES_DIR is unchanged"; done

# 6. Only now replace the docs images.
mkdir -p "$IMAGES_DIR" || fail "cannot create $IMAGES_DIR"
for name in $IMAGE_NAMES; do cp "$TMP_IMAGES/$name.png" "$IMAGES_DIR/$name.png" || fail "could not write $IMAGES_DIR/$name.png"; done
echo "images written to $IMAGES_DIR:"
for name in $IMAGE_NAMES; do
  echo "  $name.png  $(python3 -c "import struct,sys;d=open(sys.argv[1],'rb').read(24);print('%dx%d'%struct.unpack('>II',d[16:24]))" "$IMAGES_DIR/$name.png")"
done
exit 0
