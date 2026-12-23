#!/usr/bin/env python3
"""Records the fixture the docs screenshots replay: real agent runs from the scratch factoryd that launch.sh started.

usage: record-fixture.py FIXTURE_DIR

Spends agent money (about $0.5 to $0.8 with Haiku). record-fixture.sh launches the scratch factoryd, calls this and cleans up.
Seeds four tasks with seed-agent-task.sh, approves the plans of two of them, leaves one at awaiting-plan and lets one block:

  plain        approved, runs to awaiting-human          -> evidence page and diff
  question     asks the operator (at plan or implement)  -> waiting question and reply form
  no-criteria  left at awaiting-plan                     -> plan review
  blocked      worktree setup fails (free)               -> Blocked run actions

Then it exports the store rows and evidence files (packages/daemon/dist/fixture-cli.js export), archives the scratch project
(git history, Backlog task files, factory.yml) and writes SOURCES.md naming the run each part came from.
"""
import importlib.util
import json
import os
import subprocess
import sys
import tarfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("drive", os.path.join(HERE, "drive.py"))
drive = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drive)

SEED_SCRIPT = os.path.join(HERE, "seed-agent-task.sh")
FIXTURE_CLI = os.path.join(os.path.dirname(drive.__file__), "..", "..", "..", "..", "packages", "daemon", "dist", "fixture-cli.js")
PROJECT_ARCHIVE = "project.tar.gz"
ARCHIVE_EXCLUDES = (".git/worktrees",)          # worktree metadata names scratch paths; the replay has no worktrees
SOURCES_FILE = "SOURCES.md"
WAIT_PLAN_S = 300
WAIT_RUN_S = 600
POLL_S = 3
# Seed kind -> task title made by seed-agent-task.sh
KINDS = {
    "plain": "Write hello.txt",
    "question": "Pick the project slogan",
    "no-criteria": "Add a greeting file",
    "blocked": "Setup that fails",
}
LEAK_MARKERS = ("/tmp/verify-factory", "/Users/")


def say(text):
    print(f"[{time.strftime('%H:%M:%S')}] {text}", flush=True)


def seed(kind):
    r = subprocess.run(["bash", SEED_SCRIPT, kind], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"record: seeding {kind} failed: {r.stderr.strip()}")
    say(r.stdout.strip())


def runs_by_title(run):
    _, tasks = run.api(f"/api/projects/{run.slug}/tasks")
    titles = {t["taskId"]: t["title"] for t in tasks["tasks"]}
    _, body = run.api("/api/runs")
    runs = body["runs"] if isinstance(body, dict) else body
    return {titles.get(r["taskId"]): r for r in runs}


def wait_state(run, kind, states, timeout):
    title = KINDS[kind]
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        last = runs_by_title(run).get(title)
        if last and last["state"] in states:
            return last
        if last and last["state"] in {"aborted"} | ({"blocked"} - set(states)):
            sys.exit(f"record: {kind} run {last['id']} ended in {last['state']}")
        time.sleep(POLL_S)
    sys.exit(f"record: {kind} run did not reach {states} within {timeout}s (last: {last})")


def archive_project(project, out_path):
    def keep(info):
        return None if any(info.name.endswith(x) or f"/{x}" in info.name for x in ARCHIVE_EXCLUDES) else info
    with tarfile.open(out_path, "w:gz") as tar:
        tar.add(project, arcname=".", filter=keep)


def scan_archive_for_leaks(path):
    with tarfile.open(path) as tar:
        for member in tar.getmembers():
            if not member.isfile():
                continue
            data = tar.extractfile(member).read()
            for marker in LEAK_MARKERS:
                if marker.encode() in data:
                    sys.exit(f"record: {member.name} in the project archive names a machine path ({marker}); not keeping the fixture")


def main():
    if len(sys.argv) != 2 or sys.argv[1] in ("-h", "--help"):
        print(__doc__)
        sys.exit(0 if len(sys.argv) == 2 else 2)
    out = os.path.abspath(sys.argv[1])
    state = drive.load_state()
    if os.path.realpath(out).startswith(os.path.realpath(state["ROOT"]) + os.sep):
        sys.exit("record: the fixture folder must be outside the scratch root")
    run = drive.Run(state, state["EVIDENCE_DIR"])

    for kind in ("plain", "question", "no-criteria"):
        seed(kind)
    runs = {}
    for kind in ("plain", "question", "no-criteria"):
        # The question seed usually asks during the plan step, so its run waits on the operator without a plan to approve.
        wanted = {"awaiting-plan", "awaiting-human"} if kind == "question" else {"awaiting-plan"}
        runs[kind] = wait_state(run, kind, wanted, WAIT_PLAN_S)
        say(f"{kind}: run {runs[kind]['id']} is {runs[kind]['state']}")
    for kind in ("plain", "question"):
        if runs[kind]["state"] != "awaiting-plan":
            continue
        r = run.factory("approve", str(runs[kind]["id"]))
        if r.returncode != 0:
            sys.exit(f"record: approving {kind} run failed: {r.stderr.strip()}")
        runs[kind] = wait_state(run, kind, {"awaiting-human"}, WAIT_RUN_S)
        say(f"{kind}: run {runs[kind]['id']} is awaiting-human")
    seed("blocked")
    runs["blocked"] = wait_state(run, "blocked", {"blocked"}, WAIT_PLAN_S)
    say(f"blocked: run {runs['blocked']['id']} is blocked")

    os.makedirs(out, exist_ok=True)
    r = subprocess.run(["node", FIXTURE_CLI, "export", "--home", run.home, "--project", run.project, "--out", out],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"record: export failed: {r.stderr.strip()}")
    summary = json.loads(r.stdout)
    archive = os.path.join(out, PROJECT_ARCHIVE)
    archive_project(run.project, archive)
    scan_archive_for_leaks(archive)

    by_id = {r["id"]: r for r in summary["runs"]}
    lines = [
        "# Recorded fixture", "",
        f"Recorded {time.strftime('%Y-%m-%d')} by `record-fixture.sh` from one scratch run of verify-factory "
        f"(scratch run id `{state['RUN_ID']}`, factory commit `{subprocess.run(['git', 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True).stdout.strip()}`).",
        "Every row and file here was written by the real factoryd and its agents; only machine paths were replaced by placeholders.", "",
        "| Seed kind | Task | Run id | State when recorded | Models | Cost (USD) |", "|---|---|---|---|---|---|",
    ]
    for kind, r in runs.items():
        s = by_id[r["id"]]
        lines.append(f"| {kind} | {s['taskId']} | {s['id']} | {s['state']} | {', '.join(s['models']) or 'none'} | {s['costUsd']:.2f} |")
    lines += ["", f"Total cost: ${sum(s['costUsd'] for s in summary['runs']):.2f}. "
              f"`{PROJECT_ARCHIVE}` is the scratch project at that moment (git history including the run branches, Backlog tasks, factory.yml).", ""]
    with open(os.path.join(out, SOURCES_FILE), "w") as f:
        f.write("\n".join(lines))
    say(f"fixture written to {out}")


if __name__ == "__main__":
    main()
