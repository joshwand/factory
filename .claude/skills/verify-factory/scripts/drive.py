#!/usr/bin/env python3
"""Headless Playwright driver for the scratch factoryd that launch.sh started.

usage:
  drive.py journeys                          list the built-in journeys
  drive.py journey NAME                      run one: board, task-page, runs, signin-persistence, agent-question, agent-question-cli, blocked-run, plan-to-review
  drive.py journey docs-screenshots --out DIR --fixture DIR
                                             after screenshots.sh loaded the fixture: writes the named docs PNGs into DIR (see screenshots.sh)
  drive.py snap PATH NAME [--focus SEL ...]  sign in, open PATH (for example /p/vf-demo/t/TASK-5), save NAME.png, NAME.aria.txt, NAME.html;
                                             each --focus (a Playwright selector, repeatable) crops the PNG to the union of those
                                             elements plus padding and also saves NAME-full.png; without --focus the PNG is the full page
  drive.py api PATH [--method M] [--json J]  call the HTTP API with the bearer token, print the status and body, save NAME.api.json
  drive.py --help

Screenshots: a shot with focus locators is cropped to the changed area (NAME.png) and the whole page is kept next to it
(NAME-full.png) as the regression record. Every shot also logs the page-wide health checks (error banner, console errors,
page errors, failed requests) and fails when an unexpected .error-banner is present, so a crop cannot hide a broken page.

Reads the run from the state file (this checkout's file from state-path.sh, or VERIFY_FACTORY_STATE) and writes
every artifact to the run's evidence folder (override with --evidence-dir DIR; it must be outside the scratch root).
The browser is Playwright's own headless Chromium process; it never attaches to the user's Chrome.
Needs the Python package `playwright` (pip) and a chromium build in ~/Library/Caches/ms-playwright.
"""
import argparse
import json
import math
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
STATE_PATH_SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "state-path.sh")


def default_state_file():
    """The state file path lib.sh computes for this checkout; state-path.sh is the single copy of the rule."""
    out = subprocess.run(["bash", STATE_PATH_SCRIPT], capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit(f"drive: state-path.sh failed: {out.stderr.strip()}")
    return out.stdout.strip()


STATE_FILE = default_state_file()
USER_PORT = 4747
SCRATCH_PROJECT = "vf-demo"
APP_TITLE = "factory"                       # packages/web/src/App.tsx APP_TITLE (the h1)
COLUMN_ORDER = ["To Do", "Up Next", "In Progress", "Pending Review", "Done"]
VIEWPORT = {"width": 1440, "height": 900}
UI_TIMEOUT_MS = 10_000
RESTART_READY_TIMEOUT_S = 60
SNAP_SETTLE_MS = 700                        # let the board or table render after the first data arrives
AGENT_TIMEOUT_S = 240                       # how long an agent journey waits for a run to reach a state
SHOT_PAD_PX = 16                            # margin around the focused area in a cropped screenshot
FULL_SUFFIX = "-full"                       # the whole-page companion saved next to a cropped screenshot
ERROR_BANNER = ".error-banner"              # packages/web error banner (role alert)
DOCS_CONTEXT_OPTIONS = {"device_scale_factor": 1, "reduced_motion": "reduce"}   # the same pixels on every run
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
        self.console_errors, self.page_errors, self.bad_requests = [], [], []
        self.page.on("console", lambda m: self.console_errors.append(m.text) if m.type == "error" else None)
        self.page.on("pageerror", lambda e: self.page_errors.append(str(e)))
        self.page.on("requestfailed", lambda r: self.bad_requests.append(f"{r.method} {r.url} {r.failure}"))
        self.page.on("response", lambda r: self.bad_requests.append(f"{r.request.method} {r.url} {r.status}") if r.status >= 400 else None)

    def sign_in(self):
        url = self.run.open_url()
        self.run.say(f"sign in through {re.sub(r'token=[^&]+', 'token=<redacted>', url)}")
        self.page.goto(url)
        self.page.get_by_role("heading", name=APP_TITLE, level=1).wait_for()

    def crop_box(self, focus, pad):
        """Union of the focus elements in document coordinates, padded and clamped to the document."""
        locators = focus if isinstance(focus, (list, tuple)) else [focus]
        boxes = []
        for loc in locators:
            self.run.check(f"focus element is visible: {loc}", loc.first.is_visible() or self._wait_visible(loc))
            box = loc.first.bounding_box()
            self.run.check(f"focus element has a box: {loc}", box is not None and box["width"] > 0 and box["height"] > 0)
            boxes.append(box)
        scroll_x, scroll_y, doc_w, doc_h = self.page.evaluate(
            "() => [window.scrollX, window.scrollY, document.documentElement.scrollWidth, document.documentElement.scrollHeight]")
        left = max(0, min(b["x"] for b in boxes) + scroll_x - pad)
        top = max(0, min(b["y"] for b in boxes) + scroll_y - pad)
        right = min(doc_w, max(b["x"] + b["width"] for b in boxes) + scroll_x + pad)
        bottom = min(doc_h, max(b["y"] + b["height"] for b in boxes) + scroll_y + pad)
        return {"x": left, "y": top, "width": right - left, "height": bottom - top}

    def _wait_visible(self, loc):
        try:
            loc.first.wait_for(state="visible")
            return True
        except Exception:
            return False

    def shot(self, label, focus=None, pad=SHOT_PAD_PX, allow_error_banner=False):
        """Saves <stem>.png and the ARIA snapshot. With focus (a locator or a list of them) the PNG is cropped to
        those elements plus pad and the whole page goes to <stem>-full.png. Fails on an unexpected error banner."""
        self.run.n += 1
        stem = f"{self.name}-{self.run.n:02d}-{label}"
        png = self.run.path(stem + ".png")
        crop = None
        if focus is not None:
            crop = self.crop_box(focus, pad)
            self.page.screenshot(path=png, full_page=True, clip=crop)
            self.page.screenshot(path=self.run.path(stem + FULL_SUFFIX + ".png"), full_page=True)
        else:
            self.page.screenshot(path=png, full_page=True)
        aria = self.page.locator("body").aria_snapshot()
        self.run.save_text(stem + ".aria.txt", f"url: {self.page.url}\n{aria}\n")
        where = "" if crop is None else (
            f" cropped to x={crop['x']:.0f} y={crop['y']:.0f} w={crop['width']:.0f} h={crop['height']:.0f}"
            f", full page {self.run.path(stem + FULL_SUFFIX + '.png')}")
        self.run.say(f"screenshot {png}{where} at {self.page.url}")
        banners = self.page.locator(ERROR_BANNER).count()
        self.run.say(f"health {stem}: error banners {banners}, console errors {len(self.console_errors)}, "
                     f"page errors {len(self.page_errors)}, failed requests {len(self.bad_requests)}")
        for line in self.console_errors + self.page_errors + self.bad_requests:
            self.run.say(f"health {stem}: {line}")
        self.console_errors, self.page_errors, self.bad_requests = [], [], []
        if not allow_error_banner:
            self.run.check(f"no error banner on {stem}", banners == 0,
                           self.page.locator(ERROR_BANNER).first.inner_text() if banners else "")

    def docs_shot(self, name, focus=None, pad=SHOT_PAD_PX):
        """Saves <run.docs_dir>/<name>.png: the full page, or the union of the focus locators plus pad. No evidence files,
        so the docs image set holds nothing but the named PNGs. Fails on an error banner or a console or page error."""
        self.settle()
        png = os.path.join(self.run.docs_dir, name + ".png")
        if focus is None:
            self.page.screenshot(path=png, full_page=True)
        else:
            box = self.crop_box(focus, pad)
            # Whole pixels: a fractional clip makes the antialiasing of the text differ between runs.
            left, top = math.floor(box["x"]), math.floor(box["y"])
            clip = {"x": left, "y": top, "width": math.ceil(box["x"] + box["width"]) - left, "height": math.ceil(box["y"] + box["height"]) - top}
            self.page.screenshot(path=png, full_page=True, clip=clip)
        banners = self.page.locator(ERROR_BANNER).count()
        # A request aborted by navigation (the open event stream) is not a problem; an HTTP error status is.
        http_errors = [r for r in self.bad_requests if r.rsplit(" ", 1)[-1].isdigit()]
        problems = self.console_errors + self.page_errors + http_errors
        self.console_errors, self.page_errors, self.bad_requests = [], [], []
        self.run.say(f"docs image {png}: error banners {banners}, problems {problems}")
        self.run.check(f"no error banner or page error on {name}", banners == 0 and not problems, "; ".join(problems))

    def settle(self):
        """Waits until the page has finished loading data and fonts, without a fixed sleep."""
        self.page.wait_for_load_state("load")
        self.page.wait_for_function("() => !/Loading/.test(document.querySelector('main').innerText)")   # "Loading steps...", "Loading decisions..."
        self.page.evaluate("() => document.fonts.ready")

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
    page.shot("board-sorted-priority", focus=page.page.locator('section.column[aria-label="To Do"]'))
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
    page.shot("task-page", focus=[page.page.locator(".task-header"), page.page.get_by_role("heading", name="Description", level=3),
                                        page.page.get_by_text("A task with a description, for the task page.")])
    run.check("header shows id, title and status",
              all(t in heading.inner_text() for t in ("TASK-5", "Seed: waiting for review", "Pending Review")), heading.inner_text())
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
    crumbs = page.page.locator("nav[aria-label=Breadcrumb]")
    run.check("breadcrumbs read Board, project, task id", all(t in crumbs.inner_text() for t in ("Board", run.slug, "TASK-5")), crumbs.inner_text())
    run.check("project name is not in the header title", run.slug not in heading.inner_text(), heading.inner_text())
    crumbs.get_by_role("link", name=run.slug, exact=True).click()
    page.page.locator("section.column").first.wait_for()
    run.check("project breadcrumb returns to the project board", page.page.url.rstrip("/").endswith(f"/p/{run.slug}"), page.page.url)


def journey_project_pill(run, page):
    """Needs a blocked run: ./seed-agent-task.sh blocked. Checks where the project pill is gone (board cards, task header) and where it stays (Needs you strip, Runs table)."""
    page.sign_in()
    blocked = wait_for_run_state(run, {"blocked"})
    task_id = blocked["taskId"]
    page.page.goto(f"{run.base}/")
    page.page.locator("section.column").first.wait_for()
    strip = page.page.get_by_label("Needs you")
    strip.wait_for()
    page.shot("pill-board", focus=[strip, page.page.locator("li.card").filter(has_text=task_id)])
    card = page.page.locator("li.card").filter(has_text=task_id)
    run.check("board card with an open run shows task id and run chip", card.count() == 1 and card.locator("a.task-id").count() == 1
              and card.locator(".card-run").count() == 1, str(card.count()))
    run.check("no project pill on any board card", page.page.locator("li.card .chip-project").count() == 0)
    run.check("Needs you strip keeps the project pill", strip.locator(".chip-project", has_text=run.slug).count() >= 1, strip.inner_text())
    page.page.goto(f"{run.base}/runs")
    row = page.page.locator("table.runs tbody tr").filter(has_text=task_id)
    row.first.wait_for()
    page.shot("pill-runs", focus=page.page.locator("table.runs"))
    run.check("Runs table keeps the project pill", row.first.locator(".chip-project", has_text=run.slug).count() == 1, row.first.inner_text())
    page.page.goto(f"{run.base}/p/{run.slug}/t/{task_id}")
    page.page.locator(".task-header").wait_for()
    page.shot("pill-task-header", focus=page.page.locator(".task-header"))
    run.check("task header has no project pill", page.page.locator(".task-header .chip-project").count() == 0)


def journey_runs(run, page):
    page.sign_in()
    page.page.get_by_role("link", name="Runs", exact=True).click()
    page.page.wait_for_url(re.compile(r"/runs$"))
    page.shot("runs-view", focus=page.page.locator("table.runs, :text(\"No runs yet\")"))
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
    other.shot("fresh-context-signed-out", allow_error_banner=True)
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
    page.shot("question-board-strip", focus=strip)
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
    page.shot("question-open", focus=box)
    box.fill("Ship it fast.")
    page.shot("question-typed", focus=box)
    page.page.get_by_role("button", name="Send").click()
    page.page.get_by_role("status").filter(has_text="Reply sent").wait_for()
    page.shot("question-sent", focus=page.page.get_by_role("status").filter(has_text="Reply sent"))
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
    page.shot("blocked-open", focus=group)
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
    page.shot("blocked-after-retry", focus=group)
    group.get_by_role("button", name="Abort").click()
    group.wait_for(state="detached")
    page.shot("blocked-aborted")
    status, body = run.api(f"/api/runs/{fresh['id']}")
    json_dump(run, "blocked-run-2-after-abort.json", body)
    run.check("the new run is aborted in the API", body["run"]["state"] == "aborted", body["run"]["state"])
    status, tasks = run.api(f"/api/projects/{run.slug}/tasks")
    json_dump(run, "blocked-board-tasks-after-abort.json", tasks)


PLAN_STAGES = ("implement", "verify", "review", "awaiting-human")   # states the plan-to-review journey photographs, in order
PLAN_FAILED_STATES = {"blocked", "aborted"}
PLAN_APPROVE_LABEL = "Approve plan"                 # packages/web/src/components/PlanReview.tsx APPROVE_PLAN_LABEL
PLAN_CONFIRM_LABEL = "Confirm approve plan"         # CONFIRM_APPROVE_PLAN_LABEL
PLAN_CHIP_TEXT = "Plan to approve"                  # board card chip for an awaiting-plan run
REVIEW_CHIP_TEXT = "Ready for review"               # board card chip for an awaiting-human run
PLAN_POLL_S = 1


def run_section(page):
    """The task page's Run panel: the first task section, which holds the Run heading, its facts and the run actions."""
    return page.page.locator("section.task-section").first


def journey_plan_to_review(run, page):
    """Approves the plan in the browser, then follows one run through implement, verify and review to awaiting-human.
    Needs ./seed-agent-task.sh plain first (agent spend). Fails if the run blocks or aborts, for example at verify."""
    page.sign_in()
    parked = wait_for_run_state(run, {"awaiting-plan"})
    run_id, task_id = parked["id"], parked["taskId"]
    page.page.goto(f"{run.base}/")
    strip = page.page.get_by_label("Needs you")
    strip.wait_for()
    run.check("Needs you strip lists the awaiting-plan task", task_id in strip.inner_text(), strip.inner_text())
    run.check("Needs you strip says Plan to approve", PLAN_CHIP_TEXT in strip.inner_text(), strip.inner_text())
    page.shot("awaiting-plan-board", focus=strip)
    page.page.goto(f"{run.base}/p/{run.slug}/t/{task_id}")
    actions = page.page.get_by_role("group", name="Plan actions")
    actions.wait_for()
    page.shot("awaiting-plan-task", focus=[run_section(page), actions])
    page.page.get_by_role("button", name=PLAN_APPROVE_LABEL, exact=True).click()
    confirm = page.page.get_by_role("button", name=PLAN_CONFIRM_LABEL, exact=True)
    confirm.wait_for()
    page.shot("plan-confirm", focus=actions)
    confirm.click()
    page.page.get_by_role("status").filter(has_text="approved").first.wait_for()
    page.shot("plan-approved", focus=[run_section(page), actions])
    seen, deadline = [], time.time() + 3 * AGENT_TIMEOUT_S
    while PLAN_STAGES[-1] not in seen and time.time() < deadline:
        status, body = run.api(f"/api/runs/{run_id}")
        state = body["run"]["state"]
        if state in PLAN_FAILED_STATES:
            run.check(f"run {run_id} did not stop in {state}", False, json.dumps(body["run"]))
        if state in PLAN_STAGES and state not in seen:
            seen.append(state)
            page.page.goto(f"{run.base}/p/{run.slug}/t/{task_id}")
            page.page.get_by_role("heading", name="Run", level=3).wait_for()
            page.shot(f"stage-{state}", focus=run_section(page))
        time.sleep(PLAN_POLL_S)
    run.check("run reached awaiting-human", PLAN_STAGES[-1] in seen, f"stages seen: {seen}")
    run.say(f"stages photographed: {seen}")
    page.page.goto(f"{run.base}/")
    page.page.get_by_label("Needs you").wait_for()
    page.shot("ready-for-review-board", focus=page.page.get_by_label("Needs you"))
    run.check("board says Ready for review", REVIEW_CHIP_TEXT in page.page.get_by_label("Needs you").inner_text())
    status, body = run.api(f"/api/runs/{run_id}")
    json_dump(run, "plan-to-review-run.json", body)


DOCS_CLOCK_LEAD_MS = 60_000               # the browser clock reads this long after the recording's last timestamp
DOCS_IMAGES = ("signed-out", "board", "task-page", "plan-review", "operator-question", "evidence-page", "diff", "review-actions",
               "runs", "blocked-run")


def docs_runs(run):
    """The fixture's runs by role, found from their state and data: awaiting-plan, blocked, the open question, the evidence run."""
    _, body = run.api("/api/runs")
    runs = body["runs"] if isinstance(body, dict) else body
    found = {}
    for r in runs:
        if r["state"] == "awaiting-plan":
            found["plan"] = r
        elif r["state"] == "blocked":
            found["blocked"] = r
        elif r["state"] == "awaiting-human" and r.get("openQuestion"):
            found["question"] = r
        elif r["state"] == "awaiting-human":
            found["evidence"] = r
    missing = [k for k in ("plan", "question", "evidence", "blocked") if k not in found]
    run.check("the loaded fixture has a run for each docs page", not missing, f"missing {missing}; runs: {[(r['id'], r['state']) for r in runs]}")
    return found


def journey_docs_screenshots(run, page):
    """Photographs the pages of the web app guide (DOCS_IMAGES) from the loaded fixture. Run it through screenshots.sh, which
    loads the fixture first. Spends nothing: it opens pages and never confirms an action."""
    from datetime import datetime, timezone
    rows = json.load(open(os.path.join(run.fixture_dir, "rows.json")))
    clock = datetime.fromtimestamp((rows["referenceTime"] + DOCS_CLOCK_LEAD_MS) / 1000, tz=timezone.utc)
    page.page.context.clock.set_fixed_time(clock)
    # The daemon must not have started any run of its own: the runs it reports are exactly the recorded ones, at the recorded cost.
    recorded = {r["id"]: r for r in rows["tables"]["runs"]}
    recorded_cost = round(sum(s["cost_usd"] or 0 for s in rows["tables"]["steps"]), 4)
    _, body = run.api("/api/runs")
    live = body["runs"] if isinstance(body, dict) else body
    run.check("the daemon holds exactly the recorded runs, in their recorded states",
              {r["id"]: r["state"] for r in live} == {i: r["state"] for i, r in recorded.items()}, str([(r["id"], r["state"]) for r in live]))
    run.check("no agent ran during the replay: cost equals the recording", round(sum(r["costUsd"] for r in live), 4) == recorded_cost,
              f"{sum(r['costUsd'] for r in live)} vs {recorded_cost}")
    runs = docs_runs(run)
    # A browser with no session cookie sees the app without data; photograph that before signing in.
    anonymous = page.page.context.browser.new_context(viewport=VIEWPORT)
    try:
        anon_page = anonymous.new_page()
        anon_page.clock.set_fixed_time(clock)
        anon_page.goto(f"{run.base}/")
        anon_page.get_by_role("heading", name=APP_TITLE, level=1).wait_for()
        anon_page.locator(ERROR_BANNER).first.wait_for()
        anon_page.evaluate("() => document.fonts.ready")
        anon_page.screenshot(path=os.path.join(run.docs_dir, "signed-out.png"), full_page=True)
        run.say(f"docs image signed-out.png, text: {anon_page.locator('main').inner_text()[:200]!r}")
    finally:
        anonymous.close()
    page.sign_in()
    task = lambda key: f"{run.base}/p/{run.slug}/t/{runs[key]['taskId']}"
    page.page.goto(f"{run.base}/")
    page.page.locator("section.column").first.wait_for()
    page.page.get_by_label("Needs you").wait_for()
    page.docs_shot("board")
    page.page.goto(task("plan"))
    actions = page.page.get_by_role("group", name="Plan actions")
    actions.wait_for()
    page.docs_shot("plan-review")
    page.page.goto(task("question"))
    page.page.get_by_label("Your reply").wait_for()
    page.docs_shot("operator-question")
    page.page.goto(task("evidence"))
    evidence = page.page.get_by_role("region", name="Evidence")
    evidence.wait_for()
    page.docs_shot("evidence-page", focus=evidence)
    diff = page.page.get_by_role("region", name="Diff")
    diff.wait_for()
    page.docs_shot("diff", focus=diff)
    page.page.goto(task("evidence"))
    page.page.get_by_role("heading", name="Run", level=3).wait_for()
    page.docs_shot("task-page")
    review = page.page.get_by_role("group", name="Review actions")
    review.get_by_role("button", name="Send back", exact=True).click()
    page.page.get_by_label("What should change?").wait_for()
    approve = page.page.get_by_role("group", name="Approve run")
    approve.get_by_role("button", name="Approve", exact=True).click()
    approve.get_by_role("button", name="Confirm approve", exact=True).wait_for()
    page.docs_shot("review-actions", focus=[review, approve])
    page.page.goto(f"{run.base}/runs")
    page.page.locator("table.runs tbody tr").first.wait_for()
    page.docs_shot("runs")
    page.page.goto(task("blocked"))
    group = page.page.get_by_role("group", name="Blocked run actions")
    group.wait_for()
    run.check("the blocked run offers Abort and Retry",
              group.get_by_role("button", name="Abort").count() == 1 and group.get_by_role("button", name="Retry").count() == 1)
    page.docs_shot("blocked-run")


JOURNEYS = {
    "board": journey_board,
    "task-page": journey_task_page,
    "runs": journey_runs,
    "project-pill": journey_project_pill,
    "signin-persistence": journey_signin_persistence,
    "agent-question": journey_agent_question,
    "agent-question-cli": journey_agent_question_cli,
    "blocked-run": journey_blocked_run,
    "plan-to-review": journey_plan_to_review,
    "docs-screenshots": journey_docs_screenshots,
}


def with_browser(run, name, fn, context_options=None):
    from playwright.sync_api import sync_playwright  # imported late so --help works without it
    run.log_path = run.path(f"{name}.log")
    open(run.log_path, "w").close()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)   # its own browser process
        context = browser.new_context(viewport=VIEWPORT, **(context_options or {}))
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
    j.add_argument("--out", metavar="DIR", help="docs-screenshots: folder the named PNGs are written to")
    j.add_argument("--fixture", metavar="DIR", help="docs-screenshots: the fixture folder that was loaded (for its reference time)")
    sn = sub.add_parser("snap")
    sn.add_argument("path")
    sn.add_argument("name")
    sn.add_argument("--focus", action="append", default=[], metavar="SELECTOR",
                    help="Playwright selector (CSS, role=..., text=...); crop the PNG to these elements plus padding; repeatable")
    sn.add_argument("--allow-error-banner", action="store_true", help="do not fail when the page shows .error-banner")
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
            focus = [page.page.locator(sel) for sel in args.focus] or None
            page.shot(args.name, focus=focus, allow_error_banner=args.allow_error_banner)
            run.save_text(f"{args.name}.html", page.page.content())
        try:
            with_browser(run, args.name, snap)
        except AssertionError as err:
            run.say(f"SNAP FAILED: {err}")
            sys.exit(1)
        return
    options = None
    if args.name == "docs-screenshots":
        if not args.out or not args.fixture:
            sys.exit("drive: docs-screenshots needs --out DIR and --fixture DIR")
        run.docs_dir, run.fixture_dir = os.path.abspath(args.out), os.path.abspath(args.fixture)
        os.makedirs(run.docs_dir, exist_ok=True)
        options = DOCS_CONTEXT_OPTIONS
    try:
        with_browser(run, args.name, lambda page: JOURNEYS[args.name](run, page), options)
    except AssertionError as err:
        run.say(f"JOURNEY FAILED: {err}")
        sys.exit(1)
    run.say(f"journey {args.name} passed")


if __name__ == "__main__":
    main()
