import { rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "../store/index.js";
import { diffTasks } from "./diff.js";
import { applyTaskList, type MainStatus } from "./evaluate.js";
import { JsonDocumentSplitter } from "./stream.js";
import { gitIn, makeGitRepo, task, TEST_STATUSES, testConfig } from "./test-helpers.js";
import { HOLD_KINDS, WARNING_KINDS } from "./trigger.js";
import { ProjectWatcher } from "./project-watcher.js";

const ME = "@factory";
const ON_BASE: MainStatus = { onBase: true, currentBranch: "main" };
const config = testConfig();

describe("JsonDocumentSplitter", () => {
  const doc = JSON.stringify({ a: 'x}"{\\', b: [1, { c: 2 }] }, null, 2);
  it("splits concatenated pretty-printed documents across arbitrary chunk boundaries", () => {
    const splitter = new JsonDocumentSplitter();
    const stream = `${doc}\n${doc}\n`;
    const out: string[] = [];
    for (let i = 0; i < stream.length; i += 7) out.push(...splitter.push(stream.slice(i, i + 7)));
    expect(out).toHaveLength(2);
    expect(JSON.parse(out[0]!)).toEqual(JSON.parse(doc));
  });
});

describe("diffTasks", () => {
  const stored = (id: string, status = "To Do", assignees: string[] = [], title = `Title ${id}`) => ({
    taskId: id,
    title,
    status,
    assignees,
  });

  it("reports created, removed, status and assignee changes keyed by id", () => {
    const changes = diffTasks(
      [stored("TASK-1"), stored("TASK-2"), stored("TASK-3", "To Do", ["@a"])],
      [task("TASK-1", { status: "Done" }), task("TASK-3", { assignees: ["@b"] }), task("TASK-4")],
    );
    expect(changes.map((c) => `${c.kind}:${c.taskId}`).sort()).toEqual([
      "assigneeChanged:TASK-3",
      "created:TASK-4",
      "removed:TASK-2",
      "statusChanged:TASK-1",
    ]);
  });

  it("does not treat a title change (file rename) as created or removed", () => {
    expect(diffTasks([stored("TASK-1", "To Do", [], "Old")], [task("TASK-1", { title: "New" })])).toEqual([]);
  });

  it("ignores assignee order", () => {
    expect(diffTasks([stored("TASK-1", "To Do", ["@a", "@b"])], [task("TASK-1", { assignees: ["@b", "@a"] })])).toEqual([]);
  });
});

describe("applyTaskList (diff, snapshot, trigger)", () => {
  let store: Store;
  let projectId: number;
  beforeEach(() => {
    store = Store.open(":memory:");
    projectId = store.upsertProject({ mainPath: "/p/a", slug: "a" }).id;
  });
  afterEach(() => store.close());

  const apply = (tasks: ReturnType<typeof task>[], mainStatus: MainStatus = ON_BASE, cfg = config) =>
    applyTaskList({ store, projectId, config: cfg, tasks, mainStatus, factoryVersion: "v1" });
  const kinds = () => store.listEvents({ projectId }).map((e) => `${e.kind}:${e.taskId}`).reverse();
  const queuedFor = (id: string) => store.listRunsForTask(projectId, id).filter((r) => r.state === "queued");

  it("persists events and updates the snapshot", () => {
    apply([task("TASK-1")]);
    apply([task("TASK-1", { status: "Done" }), task("TASK-2")]);
    apply([task("TASK-2", { assignees: ["@x"], title: "Renamed" })]);
    expect(kinds()).toEqual([
      "task.created:TASK-1",
      "task.statusChanged:TASK-1",
      "task.created:TASK-2",
      "task.assigneeChanged:TASK-2",
      "task.removed:TASK-1",
    ]);
    expect(store.listTaskSnapshots(projectId).map((s) => [s.taskId, s.title, s.assignees])).toEqual([
      ["TASK-2", "Renamed", ["@x"]],
    ]);
  });

  it("diffs the first emission after a restart against the stored snapshot", () => {
    apply([task("TASK-1"), task("TASK-2")]);
    const before = store.listEvents({ projectId }).length;
    // Factory was down: TASK-1 finished, TASK-2 deleted, TASK-3 added, nothing else changed.
    const result = apply([task("TASK-1", { status: "Done" }), task("TASK-3")]);
    expect(result.changes.map((c) => `${c.kind}:${c.taskId}`).sort()).toEqual([
      "created:TASK-3",
      "removed:TASK-2",
      "statusChanged:TASK-1",
    ]);
    expect(store.listEvents({ projectId }).length).toBe(before + 3);
    // An identical emission after that is a no-op.
    expect(apply([task("TASK-1", { status: "Done" }), task("TASK-3")]).changes).toEqual([]);
  });

  it("treats a change of labels alone as no change: no event, no run, no run state change", () => {
    apply([task("TASK-1", { status: "Next Up" })]);
    const id = store.createRun({ projectId, taskId: "TASK-1", state: "awaiting-plan", factoryVersion: "v1" }).id;
    const events = store.listEvents({ projectId }).length;
    const result = apply([task("TASK-1", { status: "Next Up", labels: ["factory:awaiting-plan", "keep-me"] })]);
    expect(result.changes).toEqual([]);
    expect(result.queuedRuns).toEqual([]);
    expect(result.planApprovals).toEqual([]);
    expect(store.listEvents({ projectId }).length).toBe(events);
    expect(store.getRun(id)!.state).toBe("awaiting-plan");
    expect(store.listRunsForTask(projectId, "TASK-1")).toHaveLength(1);
  });

  describe("closing runs of done tasks", () => {
    const openRunIn = (taskId: string, state: string) => {
      const run = store.createRun({ projectId, taskId, state, factoryVersion: "v1" });
      return run.id;
    };
    const stateOf = (id: number) => store.getRun(id)!.state;

    it("closes an awaiting-human run when its task moves to Done and records an event", () => {
      apply([task("TASK-1", { status: "In Review" })]);
      const id = openRunIn("TASK-1", "awaiting-human");
      const result = apply([task("TASK-1", { status: "Done" })]);
      expect(stateOf(id)).toBe("done");
      expect(store.listOpenRuns(projectId)).toEqual([]);
      expect(result.events.map((e) => e.kind)).toContain("run.closedTaskDone");
    });

    it("closes an awaiting-plan run when its task moves to Done", () => {
      apply([task("TASK-1", { status: "Next Up" })]);
      const id = openRunIn("TASK-1", "awaiting-plan");
      apply([task("TASK-1", { status: "Done" })]);
      expect(stateOf(id)).toBe("done");
    });

    it("reports an awaiting-plan run whose task is in the active status, whether the move came before or after the run parked", () => {
      apply([task("TASK-1", { status: "Next Up" })]);
      const id = openRunIn("TASK-1", "awaiting-plan");
      expect(apply([task("TASK-1", { status: "Next Up" })]).planApprovals).toEqual([]);
      expect(apply([task("TASK-1", { status: "In Progress" })]).planApprovals.map((r) => r.id)).toEqual([id]);
      // Moved before the run parked: the first evaluation after it parked, with no task change, still reports it.
      apply([task("TASK-2", { status: "In Progress" })]);
      const later = openRunIn("TASK-2", "awaiting-plan");
      expect(apply([task("TASK-1", { status: "In Progress" }), task("TASK-2", { status: "In Progress" })]).planApprovals.map((r) => r.id)).toEqual([id, later]);
    });

    it("does not report runs past awaiting-plan, such as the claimed run factory's own claim write moves to the active status", () => {
      apply([task("TASK-1", { status: "In Progress" })]);
      openRunIn("TASK-1", "claimed");
      expect(apply([task("TASK-1", { status: "In Progress" })]).planApprovals).toEqual([]);
      apply([task("TASK-2", { status: "In Progress" })]);
      openRunIn("TASK-2", "awaiting-human");
      expect(apply([task("TASK-2", { status: "In Progress" })]).planApprovals).toEqual([]);
    });

    it("closes a stale awaiting-human run of a task already stored as Done", () => {
      apply([task("TASK-1", { status: "Done" })]);
      const id = openRunIn("TASK-1", "awaiting-human");
      apply([task("TASK-1", { status: "Done" })]);
      expect(stateOf(id)).toBe("done");
    });

    it("leaves mid-flight, queued and blocked runs of a done task alone", () => {
      for (const state of ["queued", "implement", "verify", "evidence", "merging", "blocked"]) {
        const tid = `TASK-${state}`;
        apply([task(tid, { status: "In Progress" })]);
        const id = openRunIn(tid, state);
        apply([task(tid, { status: "Done" })]);
        expect(stateOf(id)).toBe(state);
      }
    });

    it("keeps the run of a task that is not Done and ignores tasks with no run", () => {
      apply([task("TASK-1", { status: "In Review" }), task("TASK-2", { status: "Done" })]);
      const id = openRunIn("TASK-1", "awaiting-human");
      const result = apply([task("TASK-1", { status: "In Review" }), task("TASK-2", { status: "Done" })]);
      expect(stateOf(id)).toBe("awaiting-human");
      expect(result.events).toEqual([]);
    });

    it("uses the configured done status name and does not touch other tasks", () => {
      const cfg = testConfig({ statusMap: { ...TEST_STATUSES, done: "Shipped" } });
      apply([task("TASK-1", { status: "In Review" }), task("TASK-2", { status: "In Review" })], ON_BASE, cfg);
      const a = openRunIn("TASK-1", "awaiting-human");
      const b = openRunIn("TASK-2", "awaiting-human");
      apply([task("TASK-1", { status: "Shipped" }), task("TASK-2", { status: "In Review" })], ON_BASE, cfg);
      expect([stateOf(a), stateOf(b)]).toEqual(["done", "awaiting-human"]);
    });

    it("adds no second event on a repeated emission and queues no new run", () => {
      apply([task("TASK-1", { status: "In Review", assignees: [ME] })]);
      openRunIn("TASK-1", "awaiting-human");
      apply([task("TASK-1", { status: "Done", assignees: [ME] })]);
      const before = store.listEvents({ projectId }).length;
      const again = apply([task("TASK-1", { status: "Done", assignees: [ME] })]);
      expect(again.events).toEqual([]);
      expect(again.queuedRuns).toEqual([]);
      expect(store.listEvents({ projectId }).length).toBe(before);
    });
  });

  describe("trigger rule", () => {
    it("queues a run for a ready task with the trigger assignee and no open run", () => {
      const result = apply([task("TASK-1", { assignees: [ME] })]);
      expect(result.queuedRuns).toHaveLength(1);
      expect(result.queuedRuns[0]).toMatchObject({ taskId: "TASK-1", state: "queued", factoryVersion: "v1" });
      expect(kinds()).toContain("trigger.queued:TASK-1");
    });

    it("ignores tasks without the trigger assignee or outside ready", () => {
      const result = apply([
        task("TASK-1"),
        task("TASK-2", { assignees: ["@someone"] }),
        task("TASK-3", { assignees: [ME], status: "Done" }),
      ]);
      expect(result.queuedRuns).toEqual([]);
    });

    it("honours a custom trigger assignee and status role", () => {
      const cfg = testConfig({ trigger: { assignee: "@bot", status: "review" } });
      const result = apply([task("TASK-1", { assignees: [ME] }), task("TASK-2", { assignees: ["@bot"], status: "In Review" })], ON_BASE, cfg);
      expect(result.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-2"]);
    });

    it("does not queue twice while a run is open, across repeated emissions", () => {
      apply([task("TASK-1", { assignees: [ME] })]);
      apply([task("TASK-1", { assignees: [ME] })]);
      apply([task("TASK-1", { assignees: [ME], title: "edited" })]);
      expect(store.listRunsForTask(projectId, "TASK-1")).toHaveLength(1);
    });

    it("does not start a new run for a blocked run's task, but does after the run is aborted and the task re-enters ready", () => {
      const ready = task("TASK-1", { assignees: [ME] });
      const queued = apply([ready]).queuedRuns[0]!;
      store.updateRun(queued.id, { state: "blocked" });
      apply([task("TASK-1", { assignees: [ME], status: "In Progress" })]);
      expect(apply([ready]).queuedRuns).toEqual([]);

      store.updateRun(queued.id, { state: "aborted" });
      apply([task("TASK-1", { assignees: [ME], status: "In Progress" })]);
      const result = apply([ready]);
      expect(result.queuedRuns).toHaveLength(1);
      expect(result.queuedRuns[0]).toMatchObject({ taskId: "TASK-1", runNumber: 2, state: "queued" });
    });

    it("sweeps current state when a project is first applied", () => {
      const result = apply([task("TASK-1", { assignees: [ME] }), task("TASK-2", { assignees: [ME] })]);
      expect(result.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-1", "TASK-2"]);
    });

    describe("unmet dependencies", () => {
      it("holds with the dependency list, then starts when they are done", () => {
        apply([task("TASK-1"), task("TASK-2", { status: "Done" })]);
        const waiting = task("TASK-3", { assignees: [ME], dependencies: ["TASK-1", "TASK-2", "TASK-9"] });
        expect(apply([task("TASK-1"), task("TASK-2", { status: "Done" }), waiting]).queuedRuns).toEqual([]);
        const hold = store.getTaskHold(projectId, "TASK-3")!;
        expect(hold.kind).toBe(HOLD_KINDS.unmetDependencies);
        expect(hold.message).toContain("TASK-1 (To Do)");
        expect(hold.message).toContain("TASK-9 (not found)");
        expect(hold.message).not.toContain("TASK-2");

        // TASK-9 appears and everything is done: the held task starts.
        const result = apply([
          task("TASK-1", { status: "Done" }),
          task("TASK-2", { status: "Done" }),
          task("TASK-9", { status: "Done" }),
          waiting,
        ]);
        expect(result.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-3"]);
        expect(store.getTaskHold(projectId, "TASK-3")).toBeUndefined();
      });

      it("holds a re-triggered task with prior runs and starts it when dependencies finish", () => {
        const aborted = store.createRun({ projectId, taskId: "TASK-3", state: "aborted", factoryVersion: "v0" });
        expect(aborted.state).toBe("aborted");
        const dep = (status: string) => task("TASK-1", { status });
        apply([dep("To Do"), task("TASK-3", { status: "In Progress", assignees: [ME] })]);
        // User moves it back to ready while the dependency is still open.
        apply([dep("To Do"), task("TASK-3", { assignees: [ME], dependencies: ["TASK-1"] })]);
        expect(store.getTaskHold(projectId, "TASK-3")?.kind).toBe(HOLD_KINDS.unmetDependencies);
        const result = apply([dep("Done"), task("TASK-3", { assignees: [ME], dependencies: ["TASK-1"] })]);
        expect(result.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-3"]);
      });
    });

    describe("subtasks of a parent task", () => {
      const parent = (fields: Parameters<typeof task>[1] = {}) => task("TASK-P", { assignees: [ME], ...fields });
      const sub = (id: string, status: string) => task(id, { status, parentTaskId: "TASK-P" });

      it("holds while a subtask is open and queues one run when all are done or archived", () => {
        const first = apply([parent(), sub("TASK-P.1", "Done"), sub("TASK-P.2", "In Progress")]);
        expect(first.queuedRuns).toEqual([]);
        const hold = store.getTaskHold(projectId, "TASK-P")!;
        expect(hold.kind).toBe(HOLD_KINDS.subtasksOpen);
        expect(hold.message).toContain("TASK-P.2 (In Progress)");
        expect(hold.message).not.toContain("TASK-P.1");
        const result = apply([parent(), sub("TASK-P.1", "Done")]);
        expect(result.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-P"]);
        expect(store.getTaskHold(projectId, "TASK-P")).toBeUndefined();
      });

      it("holds a parent with an earlier aborted run and starts it when the subtasks finish", () => {
        store.createRun({ projectId, taskId: "TASK-P", state: "aborted", factoryVersion: "v0" });
        apply([parent(), sub("TASK-P.1", "To Do")]);
        expect(store.getTaskHold(projectId, "TASK-P")?.kind).toBe(HOLD_KINDS.subtasksOpen);
        const result = apply([parent(), sub("TASK-P.1", "Done")]);
        expect(result.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-P"]);
      });

      it("does not wait for subtasks when the parent has the opt-out label or no subtasks", () => {
        const result = apply([
          parent({ labels: ["no-feature-branch"] }),
          sub("TASK-P.1", "To Do"),
          task("TASK-Q", { assignees: [ME] }),
        ]);
        expect(result.queuedRuns.map((r) => r.taskId).sort()).toEqual(["TASK-P", "TASK-Q"]);
        expect(store.getTaskHold(projectId, "TASK-P")).toBeUndefined();
      });
    });

    describe("subtask cascade when a parent enters ready", () => {
      const parentIn = (status: string, fields: Parameters<typeof task>[1] = {}) =>
        task("TASK-P", { status, assignees: status === "To Do" ? [ME] : [], ...fields });
      const sub = (id: string, fields: Parameters<typeof task>[1] = {}, parentTaskId = "TASK-P") =>
        task(id, { status: "To Do", parentTaskId, ...fields });
      /** The parent sits in Draft with the given subtasks; a second emission then moves it to ready. */
      const enter = (subs: ReturnType<typeof task>[], parentFields: Parameters<typeof task>[1] = {}) => {
        apply([parentIn("Draft", parentFields), ...subs]);
        return apply([parentIn("To Do", parentFields), ...subs]);
      };
      const queued = (r: ReturnType<typeof apply>) => r.cascades.flatMap((c) => c.taskIds).sort();

      it("queues each eligible direct subtask with the assignee, ready status and base branch", () => {
        const result = enter([sub("TASK-P.1"), sub("TASK-P.2")]);
        expect(result.cascades).toEqual([
          { parentId: "TASK-P", taskIds: ["TASK-P.1", "TASK-P.2"], assignee: ME, readyStatus: "To Do", leaveAloneStatuses: ["Done", "In Progress", "In Review"], baseBranch: "main" },
        ]);
        expect(store.getTaskHold(projectId, "TASK-P")?.kind).toBe(HOLD_KINDS.subtasksOpen);
        expect(queuedFor("TASK-P")).toEqual([]);
      });

      it("includes nested subtasks", () => {
        const result = enter([sub("TASK-P.1"), sub("TASK-P.1.1", {}, "TASK-P.1")]);
        expect(queued(result)).toEqual(["TASK-P.1", "TASK-P.1.1"]);
      });

      it("leaves Done, opted-out, other-assignee, in-progress and in-review subtasks alone", () => {
        const result = enter([
          sub("TASK-P.1"),
          sub("TASK-P.2", { status: "Done" }),
          sub("TASK-P.3", { labels: ["no-feature-branch"] }),
          sub("TASK-P.3.1", {}, "TASK-P.3"),
          sub("TASK-P.4", { assignees: ["@someone"] }),
          sub("TASK-P.1.2", { assignees: ["@someone"] }, "TASK-P.1"),
          sub("TASK-P.5", { status: "In Progress" }),
          sub("TASK-P.6", { status: "In Review" }),
        ]);
        expect(queued(result)).toEqual(["TASK-P.1"]);
        const message = store.getTaskHold(projectId, "TASK-P")!.message;
        expect(message).toContain("TASK-P.4 (To Do, assigned to someone else)");
        expect(message).toContain("TASK-P.1.2 (To Do, assigned to someone else)");
        expect(message).toContain("TASK-P.3 (To Do, opted out of the feature branch)");
        expect(message).not.toContain("TASK-P.3.1");
        expect(message).toContain("TASK-P.5 (In Progress, already past the ready status)");
        expect(message).toContain("TASK-P.6 (In Review)");
        expect(message).not.toContain("TASK-P.2");
      });

      it("moves a subtask that has the assignee but is in another status, and skips one already ready with it", () => {
        const result = enter([sub("TASK-P.1", { status: "Draft", assignees: [ME] }), sub("TASK-P.2", { assignees: [ME] })]);
        expect(queued(result)).toEqual(["TASK-P.1"]);
      });

      it("does not list a cascaded subtask as left alone once factory is running it", () => {
        enter([sub("TASK-P.1"), sub("TASK-P.2", { assignees: ["@someone"], status: "In Progress" })]);
        apply([parentIn("To Do"), sub("TASK-P.1", { status: "In Progress", assignees: [ME] }), sub("TASK-P.2", { assignees: ["@someone"], status: "In Progress" })]);
        const message = store.getTaskHold(projectId, "TASK-P")!.message;
        expect(message).not.toContain("TASK-P.1 (In Progress, already past");
        expect(message).toContain("TASK-P.2 (In Progress, already past the ready status)");
      });

      it("cascades nothing when the parent has the opt-out label", () => {
        const result = enter([sub("TASK-P.1")], { labels: ["no-feature-branch"] });
        expect(result.cascades).toEqual([]);
      });

      it("cascades once: not on a repeat emission, a re-evaluation without diff, or a later subtask", () => {
        const subs = [sub("TASK-P.1")];
        expect(enter(subs).cascades).toHaveLength(1);
        expect(apply([parentIn("To Do"), ...subs]).cascades).toEqual([]);
        expect(apply([parentIn("To Do"), ...subs, sub("TASK-P.2")]).cascades).toEqual([]);
        const noDiff = applyTaskList({ store, projectId, config, tasks: [parentIn("To Do"), ...subs], mainStatus: ON_BASE, factoryVersion: "v1", diff: false });
        expect(noDiff.cascades).toEqual([]);
      });

      it("does not requeue a subtask the operator unassigned after the cascade", () => {
        enter([sub("TASK-P.1")]);
        const result = apply([parentIn("To Do"), sub("TASK-P.1", { assignees: [] })]);
        expect(result.cascades).toEqual([]);
      });

      it("cascades again when the parent leaves ready and re-enters it", () => {
        const subs = [sub("TASK-P.1")];
        enter(subs);
        apply([parentIn("Draft"), ...subs]);
        expect(queued(apply([parentIn("To Do"), ...subs]))).toEqual(["TASK-P.1"]);
      });

      it("still runs the queued subtasks and later the parent's feature merge run", () => {
        enter([sub("TASK-P.1")]);
        const sub1 = (status: string) => sub("TASK-P.1", { status, assignees: [ME] });
        const started = apply([parentIn("To Do"), sub1("To Do")]);
        expect(started.cascades).toEqual([]);
        expect(queuedFor("TASK-P.1")).toHaveLength(1);
        const finished = apply([parentIn("To Do"), sub1("Done")]);
        expect(finished.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-P"]);
      });
    });

    describe("active status without a factory run", () => {
      it("warns and never queues", () => {
        const result = apply([task("TASK-1", { assignees: [ME], status: "In Progress" })]);
        expect(result.queuedRuns).toEqual([]);
        expect(store.getTaskHold(projectId, "TASK-1")?.kind).toBe(HOLD_KINDS.activeWithoutRun);
        apply([task("TASK-1", { assignees: [ME], status: "In Progress" })]);
        expect(store.listRunsForTask(projectId, "TASK-1")).toEqual([]);
      });

      it("raises no warning when factory has an open run for the task", () => {
        store.createRun({ projectId, taskId: "TASK-1", state: "running", factoryVersion: "v1" });
        apply([task("TASK-1", { assignees: [ME], status: "In Progress" })]);
        expect(store.getTaskHold(projectId, "TASK-1")).toBeUndefined();
      });
    });

    describe("main checkout off base", () => {
      const off: MainStatus = { onBase: false, currentBranch: "feature/x" };

      it("records a project warning naming the branch and queues nothing until back on base", () => {
        const t = task("TASK-1", { assignees: [ME] });
        expect(apply([t], off).queuedRuns).toEqual([]);
        const warning = store.listProjectWarnings(projectId).find((w) => w.kind === WARNING_KINDS.mainOffBase)!;
        expect(warning.message).toContain("feature/x");
        expect(warning.message).toContain("main");
        expect(store.getTaskHold(projectId, "TASK-1")?.kind).toBe(HOLD_KINDS.mainOffBase);

        // Back on base, no task change: a re-evaluation without a diff starts the run.
        const result = applyTaskList({ store, projectId, config, tasks: [t], mainStatus: ON_BASE, factoryVersion: "v1", diff: false });
        expect(result.queuedRuns.map((r) => r.taskId)).toEqual(["TASK-1"]);
        expect(store.listProjectWarnings(projectId)).toEqual([]);
        expect(store.getTaskHold(projectId, "TASK-1")).toBeUndefined();
      });

      it("names a detached HEAD", () => {
        apply([], { onBase: false, currentBranch: null });
        expect(store.listProjectWarnings(projectId)[0]!.message).toContain("detached HEAD");
      });
    });

    describe("factory's own edits do not re-trigger", () => {
      // Queuing creates an open run before any backlog edit. The claim then moves the task
      // to active, which is not the trigger status. Later moves (review, done) also are not.
      // Every later emission is therefore skipped by "open run" or "status is not ready".
      it("skips the emissions caused by factory's claim, review and done edits", () => {
        const at = (status: string) => [task("TASK-1", { assignees: [ME], status })];
        const queued = apply(at("To Do")).queuedRuns;
        expect(queued).toHaveLength(1);
        const run = queued[0]!;
        for (const status of ["To Do", "In Progress", "In Review"]) {
          store.updateRun(run.id, { state: status === "To Do" ? "queued" : "running" });
          expect(apply(at(status)).queuedRuns).toEqual([]);
        }
        // Run merged (terminal) and task Done: nothing to start.
        store.updateRun(run.id, { state: "done" });
        expect(apply(at("Done")).queuedRuns).toEqual([]);
        expect(store.listRunsForTask(projectId, "TASK-1")).toHaveLength(1);
      });
    });

    describe("re-trigger after abort or blocked", () => {
      // "Newly enters ready": the task is ready with the trigger assignee now, and the stored
      // snapshot did not have it ready with that assignee (absent, other status, or other assignee).
      it("starts a new run only on a transition into ready, not while it sits there", () => {
        const ready = [task("TASK-1", { assignees: [ME] })];
        const first = apply(ready).queuedRuns[0]!;
        store.updateRun(first.id, { state: "aborted" });

        // Still sitting in ready after the abort, even across emissions and a restart: no run.
        expect(apply(ready).queuedRuns).toEqual([]);
        expect(apply([task("TASK-1", { assignees: [ME], title: "tweaked" })]).queuedRuns).toEqual([]);

        // Moved out and back in: new run.
        apply([task("TASK-1", { assignees: [ME], status: "Done" })]);
        const second = apply(ready).queuedRuns;
        expect(second.map((r) => r.runNumber)).toEqual([2]);
      });

      it("starts a new run when the trigger assignee is added to a task already in ready", () => {
        const first = apply([task("TASK-1", { assignees: [ME] })]).queuedRuns[0]!;
        store.updateRun(first.id, { state: "aborted" });
        apply([task("TASK-1", { assignees: [] })]);
        expect(apply([task("TASK-1", { assignees: [ME] })]).queuedRuns).toHaveLength(1);
      });

      it("does not start a run for a blocked (open) run that is re-entered", () => {
        const first = apply([task("TASK-1", { assignees: [ME] })]).queuedRuns[0]!;
        store.updateRun(first.id, { state: "blocked" });
        apply([task("TASK-1", { assignees: [ME], status: "In Progress" })]);
        expect(apply([task("TASK-1", { assignees: [ME] })]).queuedRuns).toEqual([]);
        store.updateRun(first.id, { state: "aborted" });
        expect(queuedFor("TASK-1")).toHaveLength(0);
      });
    });
  });
});

describe("ProjectWatcher base-branch recheck", () => {
  let store: Store;
  let repo: string;
  beforeEach(async () => {
    store = Store.open(":memory:");
    repo = await makeGitRepo();
  });
  afterEach(async () => {
    store.close();
    await rm(repo, { recursive: true, force: true });
  });

  it("holds while the main checkout is off base and starts the run when it returns", async () => {
    const project = store.upsertProject({ mainPath: repo, slug: "r" });
    const watcher = new ProjectWatcher({ store, project, config, factoryVersion: "v1", baseCheckIntervalMs: 50 });
    await gitIn(repo, "checkout", "-q", "-b", "side");
    await watcher.applyEmission([task("TASK-1", { assignees: [ME] })]);
    expect(store.listRunsForTask(project.id, "TASK-1")).toEqual([]);
    expect(store.listProjectWarnings(project.id)[0]!.message).toContain("side");

    await gitIn(repo, "checkout", "-q", "main");
    // The recheck timer is only armed by start(); trigger it through a no-op update.
    await watcher.updateConfig(config);
    expect(store.listRunsForTask(project.id, "TASK-1")).toHaveLength(1);
    expect(store.listProjectWarnings(project.id)).toEqual([]);
  });

  it("calls onMainBackOnBase once when main returns to base, not while on base", async () => {
    const project = store.upsertProject({ mainPath: repo, slug: "r3" });
    const calls: string[] = [];
    const watcher = new ProjectWatcher({ store, project, config, factoryVersion: "v1", onMainBackOnBase: (p) => void calls.push(p.slug) });
    await watcher.applyEmission([task("TASK-1")]);
    await watcher.updateConfig(config);
    expect(calls).toEqual([]);
    await gitIn(repo, "checkout", "-q", "-b", "side");
    await watcher.updateConfig(config);
    expect(calls).toEqual([]);
    await gitIn(repo, "checkout", "-q", "main");
    await watcher.updateConfig(config);
    await watcher.updateConfig(config);
    expect(calls).toEqual(["r3"]);
  });

  it("reports an error from onMainBackOnBase without stopping the watcher", async () => {
    const project = store.upsertProject({ mainPath: repo, slug: "r4" });
    const errors: unknown[] = [];
    const watcher = new ProjectWatcher({
      store, project, config, factoryVersion: "v1",
      onMainBackOnBase: () => { throw new Error("boom"); },
      onError: (e) => errors.push(e),
    });
    await gitIn(repo, "checkout", "-q", "-b", "side");
    await watcher.applyEmission([task("TASK-1")]);
    await gitIn(repo, "checkout", "-q", "main");
    await watcher.updateConfig(config);
    expect(errors).toHaveLength(1);
  });

  it("hands each awaiting-plan run of a task moved to the active status to onPlanApprovedByHand", async () => {
    const project = store.upsertProject({ mainPath: repo, slug: "r2" });
    const seen: number[] = [];
    const watcher = new ProjectWatcher({ store, project, config, factoryVersion: "v1", onPlanApprovedByHand: (run) => seen.push(run.id) });
    await watcher.applyEmission([task("TASK-1", { status: TEST_STATUSES.ready })]);
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-plan", factoryVersion: "v1" });
    await watcher.applyEmission([task("TASK-1", { status: TEST_STATUSES.ready })]);
    expect(seen).toEqual([]);
    await watcher.applyEmission([task("TASK-1", { status: TEST_STATUSES.active })]);
    expect(seen).toEqual([run.id]);
  });
});
