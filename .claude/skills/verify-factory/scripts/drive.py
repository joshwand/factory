#!/usr/bin/env python3
"""Headless Playwright driver for the scratch factoryd that launch.sh started.

usage:
  drive.py journeys                          list the built-in journeys
  drive.py journey NAME                      run one: board, task-page, runs, signin-persistence, agent-question, agent-question-cli, blocked-run
  drive.py snap PATH NAME                    sign in, open PATH (for example /p/vf-demo/t/TASK-5), save NAME.png, NAME.aria.txt, NAME.html
  drive.py api PATH [--method M] [--json J]  call the HTTP API with the bearer token, print the status and body, save NAME.api.json
  drive.py --help

Reads the run from the state file (VERIFY_FACTORY_STATE, default /tmp/verify-factory/current.env) and writes
every artifact to the run's evidence folder (override with --evidence-dir DIR; it must be outside the scratch root).
The browser is Playwright's own headless Chromium process; it never attaches to the user's Chrome.
Needs the Python package `playwright` (pip) and a chromium build in ~/Library/Caches/ms-playwright.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

# --- Constants ---------------------------------------------------------------
VF_BASE = os.environ.get("VERIFY_FACTORY_BASE", "/tmp/verify-factory")
STATE_FILE = os.environ.get("VERIFY_FACTORY_STATE", os.path.join(VF_BASE, "current.env"))
USER_PORT = 4747
SCRATCH_PROJECT = "vf-demo"
APP_TITLE = "factory"                       # packages/web/src/App.tsx APP_TITLE (the h1)
COLUMN_ORDER = ["To Do", "Up Next", "In Progress", "Pending Review", "Done"]
VIEWPORT = {"width": 1440, "height": 900}
UI_TIMEOUT_MS = 10_000
RESTART_READY_TIMEOUT_S = 60
SNAP_SETTLE_MS = 700                        # let the board or table render after the first data arrives
AGENT_TIMEOUT_S = 240                       # how long an agent journey waits for a run to reach a state
STATE_KEYS = ("RUN_ID", "ROOT", "FACTORY_HOME", "PROJECT", "PORT", "PID", "EVIDENCE_DIR")


def load_state():
    if not os.path.exists(STATE_FILE):
        sys.exit(f"drive: no state file at {STATE_FILE}; run launch.sh first")
    state = {}
    for line in open(STATE_FILE):
        m = re.match(r"^(\w+)='(.*)'$", line.strip())
        if m:
            state[m.group(1)] = m.group(2)
    missing = [k for k in STATE_KEYS if k not in state]
    if missing:
        sys.exit(f"drive: state file lacks {missing}")
    home = os.path.realpath(state["FACTORY_HOME"])
    if home == os.path.realpath(os.path.expanduser("~/.factory")) or int(state["PORT"]) == USER_PORT:
        sys.exit("drive: the state names the user's own factoryd; refusing")
    return state


class Run:
    """Everything a journey needs: state, the CLI, the API and the evidence writer."""

    def __init__(self, state, evidence_dir):
        self.s = state
        self.home = state["FACTORY_HOME"]
        self.port = int(state["PORT"])
        self.project = state["PROJECT"]
        self.slug = os.path.basename(self.project)
        self.evidence = evidence_dir
        os.makedirs(self.evidence, exist_ok=True)
        self.base = f"http://127.0.0.1:{self.port}"
        self.cli = os.path.join(os.path.realpath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "..")),
                                "packages", "daemon", "dist", "cli.js")
        self.n = 0
        self.log_path = None

    # -- evidence ------------------------------------------------------------
    def say(self, text):
        line = f"[{time.strftime('%H:%M:%S')}] {text}"
        print(line, flush=True)
        if self.log_path:
            with open(self.log_path, "a") as f:
                f.write(line + "\n")

    def check(self, label, ok, detail=""):
        self.say(f"{'PASS' if ok else 'FAIL'} {label}" + (f" - {detail}" if detail else ""))
        if not ok:
            raise AssertionError(f"{label}: {detail}")

    def path(self, name):
        return os.path.join(self.evidence, name)

    def save_text(self, name, text):
        with open(self.path(name), "w") as f:
            f.write(text)
        self.say(f"saved {self.path(name)}")

    # -- CLI and API ---------------------------------------------------------
    def factory(self, *args):
        env = dict(os.environ, FACTORY_HOME=self.home)
        return subprocess.run(["node", self.cli, *args], env=env, capture_output=True, text=True)

    def token(self):
        return json.load(open(os.path.join(self.home, "factoryd.json")))["token"]

    def api(self, path, method="GET", body=None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Authorization", f"Bearer {self.token()}")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, json.loads(r.read() or "null")
        except urllib.error.HTTPError as e:
            raw = e.read().decode()
            try:
                return e.code, json.loads(raw)
            except ValueError:
                return e.code, raw

    def wait_ready(self, timeout=RESTART_READY_TIMEOUT_S):
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                status, body = self.api("/api/projects")
                if status == 200 and any(p["slug"] == self.slug and p["watcher"] == "running" for p in body["projects"]):
                    return
            except Exception:
                pass
            time.sleep(1)
        raise AssertionError("factoryd did not become ready")

    def open_url(self):
        r = self.factory("open", "--print")
        if r.returncode != 0:
            raise AssertionError(f"factory open --print failed: {r.stderr.strip()}")
        return r.stdout.strip()

    def record_pid(self):
        """After a restart the daemon has a new pid; cleanup.sh must stop that one."""
        pid = str(json.load(open(os.path.join(self.home, "factoryd.json")))["pid"])
        text = open(STATE_FILE).read()
        open(STATE_FILE, "w").write(re.sub(r"^PID='.*'$", f"PID='{pid}'", text, flags=re.M))
        self.s["PID"] = pid
        self.say(f"state file now records pid {pid}")


class Page:
    """A signed-in browser page that saves a screenshot and an ARIA snapshot per step."""

    def __init__(self, run, name, context):
        self.run, self.name, self.page = run, name, context.new_page()
        self.page.set_default_timeout(UI_TIMEOUT_MS)

    def sign_in(self):
        url = self.run.open_url()
        self.run.say(f"sign in through {re.sub(r'token=[^&]+', 'token=<redacted>', url)}")
        self.page.goto(url)
        self.page.get_by_role("heading", name=APP_TITLE, level=1).wait_for()

    def shot(self, label):
        self.run.n += 1
        stem = f"{self.name}-{self.run.n:02d}-{label}"
        self.page.screenshot(path=self.run.path(stem + ".png"), full_page=True)
        aria = self.page.locator("body").aria_snapshot()
        self.run.save_text(stem + ".aria.txt", f"url: {self.page.url}\n{aria}\n")
        self.run.say(f"screenshot {self.run.path(stem + '.png')} at {self.page.url}")

    def texts(self, selector):
        return [t.strip() for t in self.page.locator(selector).all_inner_texts()]


def column_cards(page, column):
    return page.texts(f'section.column[aria-label="{column}"] li.card .card-title')


def json_dump(run, name, obj):
    run.save_text(name, json.dumps(obj, indent=2) + "\n")


# --- Journeys ----------------------------------------------------------------
def journey_board(run, page):
    page.sign_in()
    page.page.locator("section.column").first.wait_for()
    page.shot("board-default")
    columns = [c.get_attribute("aria-label") for c in page.page.locator("section.column").all()]
    run.check("lanes show a column per Backlog status, in order", columns[: len(COLUMN_ORDER)] == COLUMN_ORDER, str(columns))
    todo = column_cards(page, "To Do")
    run.check("To Do cards in Backlog order", todo == ["Seed: write the intro", "Seed: plan the release"], str(todo))
    run.check("In Progress and Pending Review cards",
              column_cards(page, "In Progress") == ["Seed: work in progress"]
              and column_cards(page, "Pending Review") == ["Seed: waiting for review"])
    run.check("Needs you strip absent while no run waits", page.page.get_by_label("Needs you").count() == 0)
    page.page.get_by_label("Sort").select_option(label="Priority")
    page.page.wait_for_url(re.compile(r"sort=priority"))
    page.shot("board-sorted-priority")
    todo = column_cards(page, "To Do")
    run.check("Priority sort puts the high-priority card first", todo[0] == "Seed: plan the release", str(todo))
    status, body = run.api(f"/api/projects/{run.slug}/tasks")
    json_dump(run, "board-api-tasks.json", body)
    run.check("API lists the same six seed tasks", status == 200 and len(body["tasks"]) == 6, f"status {status}")
    on_disk = [f for f in os.listdir(os.path.join(run.project, "backlog", "tasks")) if f.endswith(".md")]
    run.check("Backlog task files on disk match", len(on_disk) == 6, str(sorted(on_disk)))


def journey_task_page(run, page):
    from playwright.sync_api import expect
    page.sign_in()
    page.page.locator("section.column").first.wait_for()
    page.page.locator("a.task-id", has_text="TASK-5").click()
    page.page.wait_for_url(re.compile(rf"/p/{run.slug}/t/TASK-5"))
    heading = page.page.locator(".task-header h2")
    heading.wait_for()
    page.page.get_by_role("heading", name="Description", level=3).wait_for()   # task and detail loaded
    expect(heading).to_contain_text("Seed: waiting for review")
    page.shot("task-page")
    run.check("header shows id, title, project and status",
              all(t in heading.inner_text() for t in ("TASK-5", "Seed: waiting for review", run.slug, "Pending Review")), heading.inner_text())
    run.check("Run section says 'No runs yet.'", page.page.get_by_role("heading", name="Run", level=3).count() == 1
              and page.page.get_by_text("No runs yet.").count() == 1)
    run.check("description text and checkboxes named 'First criterion' and 'Second criterion' come from Backlog",
              page.page.get_by_text("A task with a description, for the task page.").count() == 1
              and page.page.get_by_role("checkbox", name="First criterion").count() == 1
              and page.page.get_by_role("checkbox", name="Second criterion").count() == 1)
    run.check("no Evidence or Diff section without a run", page.page.get_by_role("heading", name="Diff", level=3).count() == 0)
    status, body = run.api(f"/api/projects/{run.slug}/tasks/TASK-5")
    json_dump(run, "task-page-api-task.json", body)
    run.check("API task detail agrees", status == 200 and body["task"]["title"] == "Seed: waiting for review")
    page.page.get_by_role("link", name=f"Back to the {run.slug} board").click()
    page.page.locator("section.column").first.wait_for()
    run.check("back link returns to the project board", page.page.url.rstrip("/").endswith(f"/p/{run.slug}"), page.page.url)


def journey_runs(run, page):
    page.sign_in()
    page.page.get_by_role("link", name="Runs", exact=True).click()
    page.page.wait_for_url(re.compile(r"/runs$"))
    page.shot("runs-view")
    empty = page.page.get_by_text("No runs yet").count() == 1
    rows = page.page.locator("table.runs tbody tr").count()
    status, body = run.api("/api/runs")
    json_dump(run, "runs-api.json", body)
    count = len(body["runs"]) if isinstance(body, dict) and "runs" in body else len(body)
    run.check("runs view matches GET /api/runs", status == 200 and (empty and count == 0 or rows == count), f"rows {rows}, api runs {count}")


def journey_signin_persistence(run, page):
    page.sign_in()
    page.page.locator("section.column").first.wait_for()
    cookies = {c["name"]: c for c in page.page.context.cookies()}
    run.save_text("signin-cookies.txt", "\n".join(
        f"{n} expires={c['expires']} httpOnly={c['httpOnly']} sameSite={c['sameSite']}" for n, c in sorted(cookies.items())) + "\n")
    session = f"factory_session_{run.port}"
    run.check("sign-in set a persistent session cookie", session in cookies and cookies[session]["expires"] > time.time() + 86400 * 30,
              str(sorted(cookies)))
    page.shot("before-restart")
    old_pid = run.s["PID"]
    r = run.factory("restart", "--now")
    run.say(f"factory restart --now -> {r.returncode}: {r.stdout.strip()} {r.stderr.strip()}")
    run.check("factory restart succeeded", r.returncode == 0)
    run.record_pid()
    run.check("factoryd has a new pid", run.s["PID"] != old_pid, f"{old_pid} -> {run.s['PID']}")
    run.wait_ready()
    page.page.goto(run.base + "/")
    page.page.locator("section.column").first.wait_for()
    run.check("same browser context is still signed in after restart (no token in URL)", "token=" not in page.page.url)
    run.check("no error banner after restart", page.page.locator(".error-banner").count() == 0)
    page.shot("after-restart")
    fresh = page.page.context.browser.new_context(viewport=VIEWPORT)
    other = Page(run, "signin-persistence", fresh)
    other.page.goto(run.base + "/")
    other.page.locator(".error-banner").wait_for()
    other.shot("fresh-context-signed-out")
    run.check("a browser without the cookie sees the error banner", other.page.locator(".error-banner").count() == 1,
              other.page.locator(".error-banner").inner_text())
    fresh.close()


def wait_for_run_state(run, wanted, timeout=AGENT_TIMEOUT_S):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        status, body = run.api("/api/runs")
        runs = body["runs"] if isinstance(body, dict) else body
        for candidate in runs:
            last = candidate
            if candidate["state"] in wanted:
                return candidate
        time.sleep(3)
    raise AssertionError(f"no run reached {wanted} within {timeout}s; last: {last}")


def open_question(run, page):
    """Waits for a run asking a question; shows the board strip; returns (run id, task id)."""
    waiting = wait_for_run_state(run, {"awaiting-human"})
    page.page.goto(f"{run.base}/")
    strip = page.page.get_by_label("Needs you")
    strip.wait_for()
    page.shot("question-board-strip")
    run.check("Needs you strip lists the task", waiting["taskId"] in strip.inner_text(), strip.inner_text())
    return waiting["id"], waiting["taskId"]


def wait_run_resumed(run, run_id):
    deadline = time.time() + AGENT_TIMEOUT_S
    while time.time() < deadline:
        status, body = run.api(f"/api/runs/{run_id}")
        if body["run"]["state"] != "awaiting-human":
            return body
        time.sleep(2)
    raise AssertionError("run is still awaiting-human after the reply")


def journey_agent_question(run, page):
    """Answers an agent question in the web app. Needs ./seed-agent-task.sh question first (agent spend)."""
    page.sign_in()
    run_id, task_id = open_question(run, page)
    page.page.goto(f"{run.base}/p/{run.slug}/t/{task_id}")
    box = page.page.get_by_label("Your reply")
    box.wait_for()
    page.shot("question-open")
    box.fill("Ship it fast.")
    page.shot("question-typed")
    page.page.get_by_role("button", name="Send").click()
    page.page.get_by_role("status").filter(has_text="Reply sent").wait_for()
    page.shot("question-sent")
    body = wait_run_resumed(run, run_id)
    json_dump(run, "question-run-after-reply.json", body)
    run.check("run left awaiting-human after the web reply", body["run"]["state"] != "awaiting-human", body["run"]["state"])


def journey_agent_question_cli(run, page):
    """Answers the same kind of question with `factory reply`; the browser only shows the result."""
    page.sign_in()
    run_id, task_id = open_question(run, page)
    r = run.factory("reply", str(run_id), "Ship it fast.")
    run.save_text("question-cli-reply.txt", f"exit {r.returncode}\nstdout: {r.stdout}\nstderr: {r.stderr}\n")
    run.check("factory reply exited 0", r.returncode == 0, r.stderr.strip())
    body = wait_run_resumed(run, run_id)
    page.page.goto(f"{run.base}/p/{run.slug}/t/{task_id}")
    page.page.get_by_role("heading", name="Run", level=3).wait_for()
    page.shot("question-cli-after")
    json_dump(run, "question-cli-run-after-reply.json", body)
    run.check("run left awaiting-human after factory reply", body["run"]["state"] != "awaiting-human", body["run"]["state"])


def journey_blocked_run(run, page):
    """Needs a blocked run: ./seed-agent-task.sh blocked (see features/abort-and-retry.md). Retries it once, then aborts the new run."""
    page.sign_in()
    blocked = wait_for_run_state(run, {"blocked"})
    first_id, task_id = blocked["id"], blocked["taskId"]
    page.page.goto(f"{run.base}/p/{run.slug}/t/{task_id}")
    group = page.page.get_by_role("group", name="Blocked run actions")
    group.wait_for()
    page.shot("blocked-open")
    run.check("block reason is shown", "Blocked because" in group.inner_text(), group.inner_text())
    group.get_by_role("button", name="Retry").click()
    deadline = time.time() + AGENT_TIMEOUT_S
    fresh = None
    while time.time() < deadline and fresh is None:
        status, body = run.api("/api/runs")
        newer = [r for r in body["runs"] if r["id"] > first_id and r["taskId"] == task_id]
        fresh = newer[0] if newer else None
        time.sleep(1)
    run.check("Retry created a new run for the same task", fresh is not None, str(fresh))
    status, old = run.api(f"/api/runs/{first_id}")
    json_dump(run, "blocked-run-1-after-retry.json", old)
    run.say(f"run {first_id} is now {old['run']['state']}; new run {fresh['id']} is {fresh['state']}")
    fresh = wait_for_run_state(run, {"blocked"})
    page.page.goto(f"{run.base}/p/{run.slug}/t/{task_id}")
    group = page.page.get_by_role("group", name="Blocked run actions")
    group.wait_for()
    page.shot("blocked-after-retry")
    group.get_by_role("button", name="Abort").click()
    group.wait_for(state="detached")
    page.shot("blocked-aborted")
    status, body = run.api(f"/api/runs/{fresh['id']}")
    json_dump(run, "blocked-run-2-after-abort.json", body)
    run.check("the new run is aborted in the API", body["run"]["state"] == "aborted", body["run"]["state"])
    status, tasks = run.api(f"/api/projects/{run.slug}/tasks")
    json_dump(run, "blocked-board-tasks-after-abort.json", tasks)


JOURNEYS = {
    "board": journey_board,
    "task-page": journey_task_page,
    "runs": journey_runs,
    "signin-persistence": journey_signin_persistence,
    "agent-question": journey_agent_question,
    "agent-question-cli": journey_agent_question_cli,
    "blocked-run": journey_blocked_run,
}


def with_browser(run, name, fn):
    from playwright.sync_api import sync_playwright  # imported late so --help works without it
    run.log_path = run.path(f"{name}.log")
    open(run.log_path, "w").close()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)   # its own browser process
        context = browser.new_context(viewport=VIEWPORT)
        try:
            fn(Page(run, name, context))
        finally:
            browser.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--evidence-dir")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("journeys")
    j = sub.add_parser("journey")
    j.add_argument("name", choices=sorted(JOURNEYS))
    sn = sub.add_parser("snap")
    sn.add_argument("path")
    sn.add_argument("name")
    a = sub.add_parser("api")
    a.add_argument("path")
    a.add_argument("--method", default="GET")
    a.add_argument("--json")
    args = ap.parse_args()
    if args.cmd == "journeys":
        print("\n".join(sorted(JOURNEYS)))
        return
    state = load_state()
    evidence = args.evidence_dir or state["EVIDENCE_DIR"]
    if os.path.realpath(evidence).startswith(os.path.realpath(state["ROOT"]) + os.sep):
        sys.exit("drive: the evidence dir must be outside the scratch root; cleanup removes the root")
    run = Run(state, evidence)
    if args.cmd == "api":
        status, body = run.api(args.path, args.method, json.loads(args.json) if args.json else None)
        print(status, json.dumps(body, indent=2))
        stem = re.sub(r"\W+", "-", f"{args.method}{args.path}").strip("-")
        run.save_text(f"{stem}.api.json", json.dumps({"status": status, "body": body}, indent=2) + "\n")
        sys.exit(0 if status < 400 else 1)
    if args.cmd == "snap":
        def snap(page):
            page.sign_in()
            page.page.goto(run.base + args.path)
            # The page keeps an event stream open, so the network never goes idle; wait for the data instead.
            page.page.wait_for_load_state("load")
            page.page.get_by_role("main").wait_for()
            page.page.wait_for_function("() => !document.querySelector('main').innerText.trim().startsWith('Loading')")
            page.page.wait_for_timeout(SNAP_SETTLE_MS)
            page.shot(args.name)
            run.save_text(f"{args.name}.html", page.page.content())
        with_browser(run, args.name, snap)
        return
    try:
        with_browser(run, args.name, lambda page: JOURNEYS[args.name](run, page))
    except AssertionError as err:
        run.say(f"JOURNEY FAILED: {err}")
        sys.exit(1)
    run.say(f"journey {args.name} passed")


if __name__ == "__main__":
    main()
