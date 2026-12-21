import type { ServerResponse } from "node:http";
import { computeRunStatus, type RunStatus, type Store, type StoreChange } from "@factory/core";
import { STATUS } from "./auth.js";

/** Interval between SSE heartbeat comments that keep idle proxies and browsers connected. */
export const SSE_HEARTBEAT_MS = 15_000;
export const SSE_CONTENT_TYPE = "text/event-stream; charset=utf-8";
const HEARTBEAT_COMMENT = ": heartbeat\n\n";
const CONNECTED_COMMENT = ": connected\n\n";

export interface RunChangeData {
  kind: "run";
  id: number;
  projectSlug: string;
  taskId: string;
  state: string;
  outcome: string | null;
  updatedAt: number;
  status: RunStatus;
}

export interface StepChangeData {
  kind: "step";
  id: number;
  runId: number;
  role: string;
  state: string;
  model: string | null;
  costUsd: number | null;
  endedAt: number | null;
  /** The status of the step's run after this change; null when the run is gone. */
  runStatus: RunStatus | null;
}

export interface EventChangeData {
  kind: "event";
  id: number;
  runId: number | null;
  projectSlug: string | null;
  taskId: string | null;
}

export interface ProjectChangeData {
  kind: "project";
  id: number;
  slug: string;
}

export interface BuildStatus {
  pending: boolean;
  detectedAt: number | null;
  autoRestart: boolean;
  restarting: boolean;
  /** Why the last automatic restart was not done or failed; null when there is no problem. */
  error: string | null;
}

/** Pushed to every open stream when the build watcher's status changes. */
export interface FactorydChangeData {
  kind: "factoryd";
  build: BuildStatus;
}

export type ChangeData = RunChangeData | StepChangeData | EventChangeData | ProjectChangeData;

export interface SseFilter {
  projectId?: number;
  runId?: number;
}

/** Builds the payload for one change, or undefined when the row is gone. */
export function changeData(store: Store, change: StoreChange): ChangeData | undefined {
  const slugOf = (projectId: number | undefined): string | null =>
    projectId === undefined ? null : (store.getProject(projectId)?.slug ?? null);
  switch (change.kind) {
    case "run": {
      const run = store.getRun(change.id);
      if (!run) return undefined;
      return {
        kind: "run",
        id: run.id,
        projectSlug: slugOf(run.projectId) ?? "",
        taskId: run.taskId,
        state: run.state,
        outcome: run.outcome,
        updatedAt: run.updatedAt,
        status: computeRunStatus(store, run),
      };
    }
    case "step": {
      const step = store.getStep(change.id);
      if (!step) return undefined;
      const run = store.getRun(step.runId);
      return {
        kind: "step",
        id: step.id,
        runId: step.runId,
        role: step.role,
        state: step.state,
        model: step.model,
        costUsd: step.costUsd,
        endedAt: step.endedAt,
        runStatus: run ? computeRunStatus(store, run) : null,
      };
    }
    case "project": {
      const project = store.getProject(change.id);
      return project ? { kind: "project", id: project.id, slug: project.slug } : undefined;
    }
    case "event":
      return {
        kind: "event",
        id: change.id,
        runId: change.runId ?? null,
        projectSlug: slugOf(change.projectId),
        taskId: change.taskId ?? null,
      };
  }
}

function passes(filter: SseFilter, change: StoreChange): boolean {
  if (filter.projectId !== undefined && change.projectId !== filter.projectId) return false;
  if (filter.runId !== undefined && change.runId !== filter.runId) return false;
  return true;
}

/** Formats one SSE message; event-kind changes carry their store event id as `id:`. */
export function formatSseMessage(data: ChangeData | FactorydChangeData): string {
  const idLine = data.kind === "event" ? `id: ${data.id}\n` : "";
  return `event: ${data.kind}\n${idLine}data: ${JSON.stringify(data)}\n\n`;
}

/** Tracks open SSE streams so they can be counted and ended when the server closes. */
export class SseHub {
  private readonly clients = new Set<() => void>();
  private readonly writers = new Set<(chunk: string) => void>();

  constructor(
    private readonly store: Store,
    private readonly heartbeatMs: number = SSE_HEARTBEAT_MS,
  ) {}

  get clientCount(): number {
    return this.clients.size;
  }

  /** Sends a message to every open stream, whatever its filter. */
  broadcast(data: FactorydChangeData): void {
    const message = formatSseMessage(data);
    for (const write of this.writers) write(message);
  }

  /** Starts a stream on `res`, subscribed to store changes until the client or server closes it. */
  open(res: ServerResponse, filter: SseFilter): void {
    res.writeHead(STATUS.ok, {
      "Content-Type": SSE_CONTENT_TYPE,
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
    });
    res.write(CONNECTED_COMMENT);

    const unsubscribe = this.store.onChange((change) => {
      if (!passes(filter, change)) return;
      const data = changeData(this.store, change);
      if (data) res.write(formatSseMessage(data));
    });
    const write = (chunk: string): void => {
      res.write(chunk);
    };
    this.writers.add(write);
    const heartbeat = setInterval(() => res.write(HEARTBEAT_COMMENT), this.heartbeatMs);
    heartbeat.unref();

    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      this.clients.delete(close);
      this.writers.delete(write);
      if (!res.writableEnded) res.end();
    };
    this.clients.add(close);
    res.on("close", close);
  }

  /** Ends every open stream. */
  closeAll(): void {
    for (const close of [...this.clients]) close();
  }
}
