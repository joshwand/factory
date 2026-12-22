import { describe, expect, it } from "vitest";
import { ApiError, getJson, postRunAction, withProject } from "./api.js";
import { formatCost, formatDuration, runElapsedMs } from "./format.js";
import { project, run, task } from "./fixtures.js";
import { RUN_STATES, type RunSummary } from "./types.js";
import { parseRoute, routePath, withRouteProject } from "./route.js";
import { canAbortLive, canApprove, canResolveConflicts, canResolveConflictsFromStatus, canApprovePlan, waitingOn, filterRuns, isActive, isWorking, needsHuman, needsYou, runChipClass, sortRuns, stateLabel } from "./runs.js";
import { applyRunMessage, applyStepMessage, emptyState, sortTasksById, stepChangesCost } from "./state.js";
import { RECONNECT_INITIAL_MS, RECONNECT_MAX_MS, RequestSequence, nextBackoffMs, openStream, type StreamSource } from "./stream.js";
import { projectAlerts } from "./warnings.js";

describe("route", () => {
  it("parses and formats the run and artifact parameters of a task route", () => {
    const task = { page: "task" as const, project: "alpha", taskId: "TASK-3" };
    expect(parseRoute("/p/alpha/t/TASK-3", "?run=12")).toEqual({ ...task, run: 12 });
    expect(parseRoute("/p/alpha/t/TASK-3", "?run=12&artifact=logs%2Fa%20b.txt")).toEqual({ ...task, run: 12, artifact: "logs/a b.txt" });
    for (const bad of ["abc", "0", "-1", "1.5", ""]) expect(parseRoute("/p/alpha/t/TASK-3", `?run=${bad}`)).toEqual(task);
    expect(routePath({ ...task, run: 12, artifact: "logs/a b.txt" })).toBe("/p/alpha/t/TASK-3?run=12&artifact=logs%2Fa+b.txt");
    expect(parseRoute("/p/alpha/t/TASK-3", "?run=12&artifact=logs%2Fa+b.txt")).toEqual({ ...task, run: 12, artifact: "logs/a b.txt" });
    expect(routePath(task)).toBe("/p/alpha/t/TASK-3");
  });

  it("parses and formats every route", () => {
    expect(parseRoute("/", "")).toEqual({ page: "board" });
    expect(parseRoute("/p/alpha", "")).toEqual({ page: "board", project: "alpha" });
    expect(parseRoute("/runs", "?project=alpha")).toEqual({ page: "runs", project: "alpha" });
    expect(parseRoute("/p/alpha/t/TASK-3", "")).toEqual({ page: "task", project: "alpha", taskId: "TASK-3" });
    expect(parseRoute("/nope", "")).toEqual({ page: "not-found", path: "/nope" });
    for (const route of [
      { page: "board" as const },
      { page: "board" as const, project: "a b" },
      { page: "runs" as const, project: "alpha" },
      { page: "task" as const, project: "alpha", taskId: "TASK-3.1" },
    ]) {
      const path = routePath(route);
      const [pathname, search = ""] = path.split("?");
      expect(parseRoute(pathname ?? "", search ? `?${search}` : "")).toEqual(route);
    }
  });

  it("switches the project filter and drops a task page to the board", () => {
    expect(withRouteProject({ page: "runs", project: "a" }, undefined)).toEqual({ page: "runs" });
    expect(withRouteProject({ page: "task", project: "a", taskId: "T-1" }, "b")).toEqual({ page: "board", project: "b" });
  });
});

describe("run state awaiting-plan", () => {
  it("is a known run state and a run summary can carry it", () => {
    expect(RUN_STATES).toContain("awaiting-plan");
    const parked: RunSummary = { ...run(), state: "awaiting-plan" };
    expect(needsHuman(parked.state)).toBe(true);
    expect(isActive(parked.state)).toBe(true);
    expect(canApprove(parked)).toBe(false);
  });
});

describe("needs-human classification", () => {
  it("covers awaiting-human and blocked only", () => {
    expect(needsHuman("awaiting-human")).toBe(true);
    expect(needsHuman("blocked")).toBe(true);
    expect(needsHuman("awaiting-plan")).toBe(true);
    expect(needsHuman("plan")).toBe(false);
    expect(needsHuman("implement")).toBe(false);
    expect(needsHuman("evidence")).toBe(false);
    expect(needsHuman("fix")).toBe(false);
    expect(isActive("fix")).toBe(true);
    expect(isActive("evidence")).toBe(true);
    expect(needsHuman("done")).toBe(false);
  });

  it("gathers waiting runs across projects, longest wait first", () => {
    const items = needsYou({
      alpha: [task({ taskId: "A-1", openRun: run({ id: 1, state: "blocked", updatedAt: 50 }) })],
      beta: [
        task({ taskId: "B-1", openRun: run({ id: 2, state: "awaiting-human", updatedAt: 10 }) }),
        task({ taskId: "B-2", openRun: run({ id: 3, state: "implement" }) }),
      ],
    });
    expect(items.map((i) => `${i.projectSlug}/${i.task.taskId}`)).toEqual(["beta/B-1", "alpha/A-1"]);
  });
});

describe("working classification", () => {
  it("is true only for open runs doing work", () => {
    for (const state of ["claimed", "worktree", "prepare", "plan", "implement", "fix", "sync", "verify", "review", "evidence", "merging"]) {
      expect(isWorking(state)).toBe(true);
      expect(runChipClass(state)).toBe("chip-active");
    }
    for (const state of ["queued", "awaiting-human", "awaiting-plan", "blocked", "done", "aborted"]) expect(isWorking(state)).toBe(false);
  });

  it("picks the chip class: needs-you, active, queued blue, finished green", () => {
    expect(runChipClass("blocked")).toBe("chip-needs-you");
    expect(runChipClass("awaiting-human")).toBe("chip-needs-you");
    expect(runChipClass("queued")).toBe("chip-run");
    expect(runChipClass("done")).toBe("chip-done");
    expect(runChipClass("aborted")).toBe("chip-done");
  });
});

describe("runs filtering and ordering", () => {
  it("filters by project and puts active runs first", () => {
    const runs = [
      run({ id: 1, state: "done", createdAt: 300 }),
      run({ id: 2, state: "implement", createdAt: 100 }),
      run({ id: 3, projectSlug: "beta", state: "implement", createdAt: 200 }),
    ];
    expect(filterRuns(runs, "alpha").map((r) => r.id)).toEqual([1, 2]);
    expect(sortRuns(runs).map((r) => r.id)).toEqual([3, 2, 1]);
  });
});

describe("formatting", () => {
  it("formats durations and cost", () => {
    expect(formatDuration(12_000)).toBe("12s");
    expect(formatDuration(187_000)).toBe("3m 07s");
    expect(formatDuration(3_725_000)).toBe("1h 02m 05s");
    expect(formatCost(1.234)).toBe("$1.23");
  });

  it("ticks active runs from createdAt and freezes finished runs", () => {
    expect(runElapsedMs(run({ createdAt: 1000 }), 6000)).toBe(5000);
    expect(runElapsedMs(run({ state: "done", createdAt: 1000, elapsedMs: 2000 }), 99_000)).toBe(2000);
  });
});

describe("project alerts", () => {
  it("reports disabled config, watcher down and warnings by their message", () => {
    const alerts = projectAlerts(
      project({
        enabled: false,
        lastError: "bad yaml",
        watcher: "down",
        warnings: [
          { projectId: 1, kind: "main-off-base", message: "main checkout is on branch feature/x, not main", updatedAt: 1 },
          { projectId: 1, kind: "auto-commit", message: "auto_commit is on", updatedAt: 1 },
        ],
      }),
    );
    expect(alerts.map((a) => a.text)).toEqual([
      "Project disabled: bad yaml",
      "Watcher is down: factory is not picking up tasks (bad yaml)",
      "main checkout is on branch feature/x, not main",
      "auto_commit is on",
    ]);
    expect(alerts[2]?.severity).toBe("error");
  });

  it("treats a missing watcher field as unknown and a running watcher as fine", () => {
    expect(projectAlerts(project({ watcher: undefined })).map((a) => a.severity)).toEqual(["info"]);
    expect(projectAlerts(project())).toEqual([]);
  });
});

describe("SSE reducer", () => {
  const base = {
    ...emptyState,
    runs: [run({ id: 1 })],
    tasks: { alpha: [task({ openRun: run({ id: 1 }) })] },
  };

  it("updates a known run in the list and on its task card", () => {
    const { state, known } = applyRunMessage(base, {
      kind: "run", id: 1, projectSlug: "alpha", taskId: "TASK-1", state: "awaiting-human", outcome: null, updatedAt: 5,
    });
    expect(known).toBe(true);
    expect(state.runs?.[0]?.state).toBe("awaiting-human");
    expect(state.tasks.alpha?.[0]?.openRun?.state).toBe("awaiting-human");
  });

  it("copies the status of a run message onto the run list and the task card", () => {
    const status = { kind: "ready" as const, since: 5 };
    const { state } = applyRunMessage(base, {
      kind: "run", id: 1, projectSlug: "alpha", taskId: "TASK-1", state: "awaiting-human", outcome: null, updatedAt: 5, status,
    });
    expect(state.runs?.[0]?.status).toEqual(status);
    expect(state.tasks.alpha?.[0]?.openRun?.status).toEqual(status);
  });

  it("keeps the status when a run message from an older daemon has none", () => {
    const { state } = applyRunMessage(base, {
      kind: "run", id: 1, projectSlug: "alpha", taskId: "TASK-1", state: "review", outcome: null, updatedAt: 5,
    });
    expect(state.runs?.[0]?.status).toEqual(base.runs[0]!.status);
  });

  it("updates the status from a step message so the working step stays current", () => {
    const runStatus = { kind: "working" as const, role: "review", step: 4, startedAt: 9 };
    const state = applyStepMessage(base, {
      kind: "step", id: 4, runId: 1, role: "review", state: "running", model: null, costUsd: null, endedAt: null, runStatus,
    });
    expect(state.runs?.[0]?.status).toEqual(runStatus);
    expect(state.tasks.alpha?.[0]?.openRun?.status).toEqual(runStatus);
  });

  it("clears the open run when it finishes and freezes elapsed time", () => {
    const { state } = applyRunMessage(base, {
      kind: "run", id: 1, projectSlug: "alpha", taskId: "TASK-1", state: "done", outcome: "merged", updatedAt: 1_005_000,
    });
    expect(state.tasks.alpha?.[0]?.openRun).toBeNull();
    expect(state.runs?.[0]).toMatchObject({ state: "done", outcome: "merged", elapsedMs: 5000 });
  });

  it("flags an unknown run for fetching", () => {
    const result = applyRunMessage(base, {
      kind: "run", id: 9, projectSlug: "alpha", taskId: "TASK-9", state: "queued", outcome: null, updatedAt: 5,
    });
    expect(result.known).toBe(false);
  });

  it("sets the current step from a step message", () => {
    const state = applyStepMessage(base, {
      kind: "step", id: 4, runId: 1, role: "review", state: "running", model: null, costUsd: null, endedAt: null,
    });
    expect(state.runs?.[0]?.currentStepRole).toBe("review");
    expect(state.tasks.alpha?.[0]?.openRun?.currentStepRole).toBe("review");
  });

  it("asks for a cost refetch only when a finished step has a cost", () => {
    const step = { kind: "step" as const, id: 1, runId: 1, role: "x", state: "done", model: null };
    expect(stepChangesCost({ ...step, costUsd: 0.1, endedAt: 5 })).toBe(true);
    expect(stepChangesCost({ ...step, costUsd: null, endedAt: 5 })).toBe(false);
  });
});

describe("api client", () => {
  it("sends same-origin credentials and builds project queries", async () => {
    let seen: RequestInit | undefined;
    const data = await getJson<{ ok: boolean }>("/api/x", async (_url, init) => {
      seen = init;
      return new Response(JSON.stringify({ ok: true }));
    });
    expect(data.ok).toBe(true);
    expect(seen?.credentials).toBe("same-origin");
    expect(withProject("/api/runs", "a b")).toBe("/api/runs?project=a%20b");
  });

  it("turns error responses and network failures into readable ApiErrors", async () => {
    const failing = getJson("/api/x", async () => new Response(JSON.stringify({ error: { code: "conflict", message: "nope" } }), { status: 409 }));
    await expect(failing).rejects.toThrow("/api/x failed with 409: nope (conflict)");
    await expect(failing).rejects.toBeInstanceOf(ApiError);
    await expect(
      getJson("/api/x", async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow("Cannot reach factoryd for /api/x: offline");
  });
});

describe("route parsing of malformed input", () => {
  it("returns not-found for a malformed percent-encoding instead of throwing", () => {
    expect(parseRoute("/p/%E0", "")).toEqual({ page: "not-found", path: "/p/%E0" });
    expect(parseRoute("/p/a/t/%E0%A4", "")).toMatchObject({ page: "not-found" });
  });
});

describe("task ordering", () => {
  it("sorts by the numeric part of the id, ties by id", () => {
    const ids = ["TASK-10", "TASK-2", "TASK-1", "TASK-12", "ALT-2", "TASK-9"].map((taskId) => task({ taskId }));
    expect(sortTasksById(ids).map((t) => t.taskId)).toEqual(["TASK-1", "ALT-2", "TASK-2", "TASK-9", "TASK-10", "TASK-12"]);
  });
});

describe("step messages", () => {
  it("keeps the label of the highest step seen when an earlier step updates", () => {
    const base = { ...emptyState, runs: [run({ id: 1, currentStepRole: "claim" })], tasks: {} };
    const step = (id: number, role: string) => ({
      kind: "step" as const, id, runId: 1, role, state: "running", model: null, costUsd: null, endedAt: null,
    });
    const s1 = applyStepMessage(base, step(5, "implement"));
    expect(s1.runs?.[0]?.currentStepRole).toBe("implement");
    const s2 = applyStepMessage(s1, step(3, "claim"));
    expect(s2.runs?.[0]?.currentStepRole).toBe("implement");
    expect(applyStepMessage(s2, step(6, "review")).runs?.[0]?.currentStepRole).toBe("review");
  });
});

describe("open question flag", () => {
  const step = (id: number, state: string) => ({
    kind: "step" as const, id, runId: 1, role: "implement", state, model: null, costUsd: null, endedAt: null,
  });
  const base = { ...emptyState, runs: [run({ id: 1, state: "awaiting-human" })], tasks: {} };

  it("is set while the latest step is asked and cleared when a later step is not", () => {
    const asked = applyStepMessage(base, step(5, "asked"));
    expect(asked.runs?.[0]?.openQuestion).toBe(true);
    expect(applyStepMessage(asked, step(6, "running")).runs?.[0]?.openQuestion).toBe(false);
  });

  it("ignores a message about an earlier step", () => {
    const asked = applyStepMessage(base, step(5, "asked"));
    expect(applyStepMessage(asked, step(3, "done")).runs?.[0]?.openQuestion).toBe(true);
  });
});

describe("approve and run classification", () => {
  it("offers approve only to an awaiting-human run with no open question", () => {
    expect(canApprove({ state: "awaiting-human" })).toBe(true);
    expect(canApprove({ state: "awaiting-human", openQuestion: false })).toBe(true);
    expect(canApprove({ state: "awaiting-human", openQuestion: true })).toBe(false);
    for (const state of ["blocked", "queued", "implement", "merging", "done", "aborted"]) {
      expect(canApprove({ state })).toBe(false);
    }
  });

  it("treats merging as active and not waiting on the human", () => {
    expect(isActive("merging")).toBe(true);
    expect(needsHuman("merging")).toBe(false);
    expect(needsHuman("awaiting-human")).toBe(true);
  });

  it("keeps a merging run out of Needs you and active on the board", () => {
    const merging = task({ openRun: run({ state: "merging" }) });
    expect(needsYou({ alpha: [merging] })).toEqual([]);
  });
});

describe("request sequence", () => {
  it("reports only the newest request per key as latest", () => {
    const seq = new RequestSequence();
    const first = seq.begin("runs");
    const other = seq.begin("projects");
    const second = seq.begin("runs");
    expect(first()).toBe(false);
    expect(second()).toBe(true);
    expect(other()).toBe(true);
  });
});

describe("event stream reconnect", () => {
  class FakeSource implements StreamSource {
    readyState = 0;
    closed = false;
    listeners = new Map<string, (e: MessageEvent) => void>();
    addEventListener(type: string, listener: (e: MessageEvent) => void): void {
      this.listeners.set(type, listener);
    }
    close(): void {
      this.closed = true;
    }
    fire(type: string): void {
      this.listeners.get(type)?.({} as MessageEvent);
    }
  }

  it("doubles the delay up to the cap", () => {
    expect(nextBackoffMs(RECONNECT_INITIAL_MS)).toBe(4000);
    expect(nextBackoffMs(20_000)).toBe(RECONNECT_MAX_MS);
  });

  it("recreates a permanently closed source with backoff, and resets the delay after an open", () => {
    const sources: FakeSource[] = [];
    const timeouts: number[] = [];
    let pending: (() => void) | undefined;
    const events: string[] = [];
    openStream(
      () => {
        const s = new FakeSource();
        sources.push(s);
        return s;
      },
      {
        onOpen: () => events.push("open"),
        onReconnecting: () => events.push("reconnecting"),
        onClosed: (ms) => events.push(`closed:${ms}`),
        messages: {},
      },
      { setTimeout: (fn, ms) => ((pending = fn), timeouts.push(ms)), clearTimeout: () => undefined },
    );
    sources[0]!.readyState = 0;
    sources[0]!.fire("error");
    expect(events).toEqual(["reconnecting"]);

    sources[0]!.readyState = 2;
    sources[0]!.fire("error");
    pending?.();
    sources[1]!.readyState = 2;
    sources[1]!.fire("error");
    pending?.();
    expect(timeouts).toEqual([2000, 4000]);
    expect(sources).toHaveLength(3);
    expect(sources[0]!.closed).toBe(true);

    sources[2]!.fire("open");
    sources[2]!.readyState = 2;
    sources[2]!.fire("error");
    expect(timeouts).toEqual([2000, 4000, 2000]);
    expect(events).toContain("open");
  });
});

describe("stateLabel", () => {
  it("names the two waiting states for the human and leaves other states as they are", () => {
    expect(stateLabel("awaiting-plan")).toBe("Spec Review");
    expect(stateLabel("awaiting-human")).toBe("Ready for review");
    expect(stateLabel("blocked")).toBe("blocked");
    expect(stateLabel("implement")).toBe("implement");
  });

  it("offers plan approval only to awaiting-plan runs", () => {
    expect(canApprovePlan({ state: "awaiting-plan" })).toBe(true);
    expect(canApprovePlan({ state: "awaiting-human" })).toBe(false);
  });
});

describe("waitingOn and canAbortLive", () => {
  it("tells a question from a review by the open flag", () => {
    expect(waitingOn({ state: "awaiting-human", openQuestion: true })).toBe("question");
    expect(waitingOn({ state: "awaiting-human", openQuestion: false })).toBe("review");
    expect(waitingOn({ state: "awaiting-human" })).toBe("review");
    expect(waitingOn({ state: "blocked" })).toBe("unblock");
    expect(waitingOn({ state: "awaiting-plan" })).toBe("plan");
    expect(waitingOn({ state: "implement" })).toBe("nothing");
  });

  it("offers a live abort for open runs except blocked, plan-waiting and merging ones", () => {
    for (const state of ["queued", "implement", "verify", "awaiting-human"]) expect(canAbortLive({ state })).toBe(true);
    for (const state of ["blocked", "awaiting-plan", "merging", "done", "aborted"]) expect(canAbortLive({ state })).toBe(false);
  });
});

describe("open questions on the run summary", () => {
  it("clears the listed questions when the last step is no longer asked", () => {
    const asking = { ...run({ id: 1, openQuestion: true, openQuestions: [{ id: 1, question: "Which?" }] }) };
    const state = { ...emptyState, runs: [asking], tasks: { alpha: [task({ openRun: asking })] } };
    const next = applyStepMessage(state, { kind: "step", id: 9, runId: 1, role: "implement", state: "running", model: null, costUsd: null, endedAt: null });
    expect(next.runs?.[0]).toMatchObject({ openQuestion: false, openQuestions: [] });
    expect(next.tasks.alpha?.[0]?.openRun).toMatchObject({ openQuestion: false, openQuestions: [] });
  });
});

describe("postRunAction body", () => {
  it("sends the send-back comment as a JSON body to the send-back route", async () => {
    let seen: { url?: string; init?: RequestInit } = {};
    await postRunAction(7, "send-back", async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({ run: { id: 7 } }));
    }, { text: "Fix it" });
    expect(seen.url).toBe("/api/runs/7/send-back");
    expect(seen.init?.method).toBe("POST");
    expect(seen.init?.body).toBe(JSON.stringify({ text: "Fix it" }));
    expect((seen.init?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("throws an ApiError with the server's code and message", async () => {
    const failing = postRunAction(7, "send-back", async () => new Response(JSON.stringify({ error: { code: "not-sendable", message: "no" } }), { status: 409 }), { text: "x" });
    await expect(failing).rejects.toMatchObject({ code: "not-sendable", status: 409, message: "no" });
  });
});

describe("canResolveConflicts and canResolveConflictsFromStatus (a merge refused for a conflict)", () => {
  const refused = (reason: string) => ({ status: "refused", reason, detail: "d" }) as never;
  const mergeLast = [{ role: "implement" }, { role: "merge" }];
  it("is true only for an awaiting-human run with no open question whose newest step is a merge refused for a conflict", () => {
    expect(canResolveConflicts("awaiting-human", false, refused("conflict"), mergeLast)).toBe(true);
    for (const reason of ["tests-failed", "main-not-on-base", "local-changes", "uncommitted-changes", "merge-failed", "target-checked-out"]) {
      expect(canResolveConflicts("awaiting-human", false, refused(reason), mergeLast)).toBe(false);
    }
    expect(canResolveConflicts("awaiting-human", false, { status: "merged", mergeSha: "a", closeSha: null, testsRan: false }, mergeLast)).toBe(false);
    expect(canResolveConflicts("awaiting-human", false, refused("conflict"), [{ role: "merge" }, { role: "verify" }])).toBe(false);
    expect(canResolveConflicts("awaiting-human", true, refused("conflict"), mergeLast)).toBe(false);
    expect(canResolveConflicts("fix", false, refused("conflict"), mergeLast)).toBe(false);
    expect(canResolveConflicts("awaiting-human", false, undefined, mergeLast)).toBe(false);
    expect(canResolveConflicts("awaiting-human", false, refused("conflict"), undefined)).toBe(false);
  });

  it("decides from the run status alone on the board card", () => {
    const status = (reason: string) => ({ kind: "merge-refused", reason, since: 1 }) as const;
    expect(canResolveConflictsFromStatus("awaiting-human", false, status("conflict"))).toBe(true);
    for (const reason of ["tests-failed", "main-not-on-base", "local-changes", "uncommitted-changes", "merge-failed", "target-checked-out"]) {
      expect(canResolveConflictsFromStatus("awaiting-human", false, status(reason))).toBe(false);
    }
    expect(canResolveConflictsFromStatus("awaiting-human", true, status("conflict"))).toBe(false);
    expect(canResolveConflictsFromStatus("fix", false, status("conflict"))).toBe(false);
    for (const other of [{ kind: "ready", since: 1 }, { kind: "working", role: null, step: null, startedAt: null }, { kind: "review-blocks", since: 1 }] as const) {
      expect(canResolveConflictsFromStatus("awaiting-human", false, other)).toBe(false);
    }
    expect(canResolveConflictsFromStatus("awaiting-human", false, undefined)).toBe(false);
  });
});
