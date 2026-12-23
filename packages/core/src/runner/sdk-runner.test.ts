import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { Store } from "../store/index.js";
import { extractFencedJson } from "./structured-output.js";
import { FACTORY_TASK_OWNERSHIP_NOTICE } from "../guard/notice.js";
import { buildPromptHeader, buildSessionTitle, SdkSessionRunner, STRUCTURED_OUTPUT_TOOL_NAME, type QueryFn } from "./sdk-runner.js";
import type { SessionRunInput } from "./types.js";

let dir: string;
let store: Store;
let stepId: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "factory-runner-"));
  store = Store.open(join(dir, "state.db"));
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a" });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-9", state: "implementing", factoryVersion: "x" });
  stepId = store.createStep({ runId: run.id, role: "implementer", state: "running" }).id;
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;
const init = msg({ type: "system", subtype: "init", session_id: "sess-1", mcp_servers: [] });
const assistant = msg({ type: "assistant", session_id: "sess-1", parent_tool_use_id: null, message: {} });
const resultMsg = (over: Record<string, unknown> = {}) =>
  msg({
    type: "result",
    subtype: "success",
    is_error: false,
    session_id: "sess-1",
    result: "done",
    num_turns: 3,
    duration_ms: 1234,
    duration_api_ms: 1000,
    total_cost_usd: 0.0421,
    usage: { input_tokens: 0, output_tokens: 0 },
    modelUsage: {
      "claude-haiku": { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 300, cacheCreationInputTokens: 40 },
      "claude-other": { inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 3, cacheCreationInputTokens: 4 },
    },
    ...over,
  });

/** Text of a user message's content. */
function userText(m: SDKUserMessage): string {
  return typeof m.message.content === "string" ? m.message.content : JSON.stringify(m.message.content);
}

function fakeQuery(
  messages: SDKMessage[],
  seen: { prompt?: string; userMessages?: string[]; options?: Options } = {},
): QueryFn {
  return async function* (params) {
    // The runner's streaming prompt holds open until the step ends, so read only its two messages.
    const iterator = (params.prompt as AsyncIterable<SDKUserMessage>)[Symbol.asyncIterator]();
    const first = await iterator.next();
    const second = await iterator.next();
    seen.userMessages = [userText(first.value as SDKUserMessage), userText(second.value as SDKUserMessage)];
    seen.prompt = seen.userMessages[1];
    seen.options = params.options;
    // Like the CLI, answer /rename with its own result unless the test scripts it.
    const scripted = messages.filter((m) => m.type === "result").length >= 2;
    const [head, ...rest] = messages;
    const stream = scripted || !head ? messages : [head, renameResult(), ...rest];
    for (const m of stream) yield m;
  };
}

/** The local result Claude Code emits for the /rename command. */
function renameResult(): SDKMessage {
  return resultMsg({ result: "Session renamed", num_turns: 0, total_cost_usd: 0 });
}

function input(over: Partial<SessionRunInput> = {}): SessionRunInput {
  return {
    stepId,
    taskId: "TASK-9",
    step: "implement",
    title: "Add the thing",
    prompt: "Do it.",
    cwd: dir,
    model: "haiku",
    limits: { maxTurns: 20, maxBudgetUsd: 1.5, wallClockMs: 5000 },
    ...over,
  };
}

function runner(query: QueryFn, env: NodeJS.ProcessEnv = {}) {
  return new SdkSessionRunner({ store, query, env });
}

describe("caller abort", () => {
  it("aborts the query on the input signal and reports factory_aborted, keeping the child pid", async () => {
    store.recordSessionMetrics(stepId, { childPid: 4242 });
    const controller = new AbortController();
    const query: QueryFn = async function* (params) {
      yield init;
      await new Promise<void>((resolve) => params.options!.abortController!.signal.addEventListener("abort", () => resolve()));
      throw new Error("aborted");
    };
    const pending = runner(query).run(input({ signal: controller.signal }));
    setTimeout(() => controller.abort(), 10);
    const out = await pending;
    expect(out).toMatchObject({ exitSubtype: "factory_aborted", limitHit: null, isError: true });
    const step = store.listStepsInState("running")[0]!;
    expect(step.exitSubtype).toBe("factory_aborted");
    expect(step.childPid).toBe(4242);
  });
});

describe("prompt and options", () => {
  it("starts the prompt with the factory header line", async () => {
    const seen: { prompt?: string } = {};
    await runner(fakeQuery([init, resultMsg()], seen)).run(input());
    expect(seen.prompt!.split("\n")[0]).toBe("[factory] TASK-9 implement: Add the thing");
    expect(seen.prompt).toContain("Do it.");
    expect(seen.prompt).toContain(FACTORY_TASK_OWNERSHIP_NOTICE);
    expect(buildPromptHeader(input())).toBe(`[factory] TASK-9 implement: Add the thing\n\n${FACTORY_TASK_OWNERSHIP_NOTICE}`);
  });

  it("leaves the ownership notice out of a resumed session's prompt", async () => {
    const seen: { prompt?: string } = {};
    await runner(fakeQuery([init, resultMsg()], seen)).run({ ...input(), resumeSessionId: "sess-1" });
    expect(seen.prompt).toBe("[factory] TASK-9 implement: Add the thing\n\nDo it.");
  });

  it("treats an empty resume session id as a fresh session and keeps the ownership notice", async () => {
    const seen: { prompt?: string } = {};
    await runner(fakeQuery([init, resultMsg()], seen)).run({ ...input(), resumeSessionId: "" });
    expect(seen.prompt).toContain(FACTORY_TASK_OWNERSHIP_NOTICE);
    expect(seen.prompt).toContain("Do it.");
  });

  it("sends /rename with the step title before the step prompt", async () => {
    const seen: { userMessages?: string[] } = {};
    await runner(fakeQuery([init, resultMsg()], seen)).run(input());
    expect(seen.userMessages![0]).toBe("/rename [factory] TASK-9 implement");
    expect(seen.userMessages![1]).toContain("Do it.");
    expect(buildSessionTitle(input({ taskId: "TASK-3", step: "review" }))).toBe("[factory] TASK-3 review");
  });

  it("does not count the /rename command's assistant message as a turn", async () => {
    const renameResult = resultMsg({ result: "Session renamed", num_turns: 0, total_cost_usd: 0 });
    const out = await runner(fakeQuery([init, assistant, renameResult, assistant, assistant, resultMsg({ num_turns: 2 })])).run(
      input({ limits: { maxTurns: 2, maxBudgetUsd: 1.5, wallClockMs: 5000 } }),
    );
    expect(out.limitHit).toBeNull();
    expect(out.resultText).toBe("done");
  });

  it("disables auto memory for every session", async () => {
    const seen: { options?: Options } = {};
    await runner(fakeQuery([init, resultMsg()], seen)).run(input());
    expect(seen.options!.settings).toEqual({ autoMemoryEnabled: false });
  });

  it("passes explicit setting sources, strict MCP, limits and bypass permissions", async () => {
    const seen: { options?: Options } = {};
    const server = { type: "stdio" as const, command: "echo" };
    await runner(fakeQuery([init, resultMsg()], seen)).run(
      input({ mcpServers: { demo: server }, tools: ["Read"], resumeSessionId: "old-sess" }),
    );
    const o = seen.options!;
    expect(o.settingSources).toEqual(["project", "user"]);
    expect(o.strictMcpConfig).toBe(true);
    expect(o.mcpServers).toEqual({ demo: server });
    expect(o.maxTurns).toBe(20);
    expect(o.maxBudgetUsd).toBe(1.5);
    expect(o.permissionMode).toBe("bypassPermissions");
    expect(o.allowDangerouslySkipPermissions).toBe(true);
    expect(o.tools).toEqual(["Read"]);
    expect(o.resume).toBe("old-sess");
    expect(o.model).toBe("haiku");
    expect(o.cwd).toBe(dir);
    expect(typeof o.spawnClaudeCodeProcess).toBe("function");
  });

  it("defaults to no MCP servers and installs PreToolUse hooks when given", async () => {
    const seen: { options?: Options } = {};
    const hook = { matcher: "Bash", hooks: [async () => ({})] };
    await runner(fakeQuery([init, resultMsg()], seen)).run(input({ preToolUseHooks: [hook] }));
    expect(seen.options!.mcpServers).toEqual({});
    expect(seen.options!.hooks).toEqual({ PreToolUse: [hook] });
  });

  it("builds the child env from the allowlist and never passes ANTHROPIC_API_KEY", async () => {
    const seen: { options?: Options } = {};
    const env = {
      PATH: "/bin",
      HOME: "/h",
      ASDF_DIR: "/asdf",
      ANTHROPIC_API_KEY: "sk-secret",
      AWS_SECRET: "nope",
      EXTRA_OK: "yes",
    };
    await runner(fakeQuery([init, resultMsg()], seen), env).run(
      input({ extraEnvAllow: ["EXTRA_OK", "ANTHROPIC_API_KEY"] }),
    );
    expect(seen.options!.env).toEqual({ PATH: "/bin", HOME: "/h", ASDF_DIR: "/asdf", EXTRA_OK: "yes" });
  });
});

describe("credential source", () => {
  const stepRow = () => store.getStep(stepId)!;
  const initWith = (apiKeySource: string) => msg({ type: "system", subtype: "init", session_id: "sess-1", mcp_servers: [], apiKeySource });

  it("records the apiKeySource of the init message on the step", async () => {
    await runner(fakeQuery([initWith("ANTHROPIC_API_KEY"), resultMsg()])).run(input());
    expect(stepRow().authSource).toBe("ANTHROPIC_API_KEY");
  });

  it("records the subscription value none", async () => {
    await runner(fakeQuery([initWith("none"), resultMsg()])).run(input());
    expect(stepRow().authSource).toBe("none");
  });

  it("records it as soon as the init message arrives, before the step ends", async () => {
    let seenMidway: string | null | undefined;
    const query: QueryFn = async function* () {
      yield initWith("apiKeyHelper");
      seenMidway = stepRow().authSource;
      yield resultMsg();
    };
    await runner(query).run(input());
    expect(seenMidway).toBe("apiKeyHelper");
  });

  it("leaves it null when the session sends no init message", async () => {
    await runner(fakeQuery([resultMsg()])).run(input());
    expect(stepRow().authSource).toBeNull();
  });

  it("records again for a resumed session on its own step row", async () => {
    await runner(fakeQuery([initWith("none"), resultMsg()])).run(input());
    const second = store.createStep({ runId: stepRow().runId, role: "fix", state: "running" });
    await runner(fakeQuery([initWith("ANTHROPIC_API_KEY"), resultMsg()])).run(input({ stepId: second.id, resumeSessionId: "sess-1" }));
    expect(store.getStep(second.id)!.authSource).toBe("ANTHROPIC_API_KEY");
    expect(stepRow().authSource).toBe("none");
  });
});

describe("recording", () => {
  it("records identity, setting sources and metrics from the result message", async () => {
    const times = [1000, 5000];
    const r = new SdkSessionRunner({ store, query: fakeQuery([init, assistant, resultMsg()]), env: {}, now: () => times.shift()! });
    const out = await r.run(input());
    const step = store.listSteps(store.listStepsInState("running")[0]!.runId)[0]!;
    expect(step).toMatchObject({
      sessionId: "sess-1",
      model: "haiku",
      settingSources: ["project", "user"],
      startedAt: 1000,
      endedAt: 5000,
      turns: 3,
      durationMs: 1234,
      durationApiMs: 1000,
      costUsd: 0.0421,
      inputTokens: 11,
      outputTokens: 22,
      cacheReadTokens: 303,
      cacheCreateTokens: 44,
      exitSubtype: "success",
      error: null,
      childPid: null,
    });
    expect(out).toMatchObject({ sessionId: "sess-1", exitSubtype: "success", isError: false, limitHit: null, resultText: "done" });
  });

  it("records SDK limit subtypes as errors", async () => {
    const r = runner(fakeQuery([init, resultMsg({ subtype: "error_max_budget_usd", is_error: true, errors: [], total_cost_usd: 1.6 })]));
    const out = await r.run(input());
    expect(out).toMatchObject({ exitSubtype: "error_max_budget_usd", isError: true, limitHit: null });
    const step = store.listStepsInState("running")[0]!;
    expect(step.exitSubtype).toBe("error_max_budget_usd");
    expect(step.error).toBe("error_max_budget_usd");
  });

  it("reports no result when the query ends after only the /rename result", async () => {
    const query: QueryFn = async function* () {
      yield init;
      yield renameResult();
    };
    const out = await runner(query).run(input());
    expect(out).toMatchObject({ isError: true, exitSubtype: "error_no_result" });
  });

  it("records an error when the query throws without a result", async () => {
    const query: QueryFn = async function* () {
      yield init;
      throw new Error("boom");
    };
    const out = await runner(query).run(input());
    expect(out).toMatchObject({ isError: true, exitSubtype: "error_no_result", sessionId: "sess-1" });
    expect(store.listStepsInState("running")[0]!.error).toContain("boom");
  });

  it("forwards every message to the observer", async () => {
    const seen: string[] = [];
    await runner(fakeQuery([init, assistant, resultMsg()])).run(input({ onMessage: (m) => seen.push(m.type) }));
    expect(seen).toEqual(["system", "result", "assistant", "result"]);
  });

  it("records the child pid from the spawn hook while the session runs", async () => {
    let pidWhileRunning: number | null = null;
    const query: QueryFn = async function* (params) {
      const child = params.options!.spawnClaudeCodeProcess!({
        command: process.execPath,
        args: ["-e", "setTimeout(()=>{},2000)"],
        cwd: dir,
        env: { PATH: process.env.PATH },
        signal: new AbortController().signal,
      });
      yield init;
      pidWhileRunning = store.listStepsInState("running")[0]!.childPid;
      expect(pidWhileRunning).toBeGreaterThan(0);
      child.kill("SIGKILL");
      yield renameResult();
      yield resultMsg();
    };
    await runner(query).run(input());
    expect(pidWhileRunning).not.toBeNull();
    expect(store.listStepsInState("running")[0]!.childPid).toBeNull();
  });
});

describe("limits", () => {
  it("aborts the query when the wall-clock limit is crossed", async () => {
    let aborted = false;
    const query: QueryFn = async function* (params) {
      yield init;
      await new Promise<void>((resolve) => {
        params.options!.abortController!.signal.addEventListener("abort", () => {
          aborted = true;
          resolve();
        });
      });
      throw new Error("aborted");
    };
    const out = await runner(query).run(input({ limits: { maxTurns: 20, maxBudgetUsd: 1, wallClockMs: 30 } }));
    expect(aborted).toBe(true);
    expect(out).toMatchObject({ limitHit: "wall_clock", exitSubtype: "factory_wall_clock", isError: true });
    expect(store.listStepsInState("running")[0]!.exitSubtype).toBe("factory_wall_clock");
  });

  it("aborts when assistant turns pass the turn limit by the SDK's overshoot", async () => {
    let signal: AbortSignal | undefined;
    const query: QueryFn = async function* (params) {
      signal = params.options!.abortController!.signal;
      yield init;
      yield resultMsg({ result: "Session renamed", num_turns: 0, total_cost_usd: 0 });
      for (let i = 0; i < 10 && !signal.aborted; i++) yield assistant;
    };
    const out = await runner(query).run(input({ limits: { maxTurns: 2, maxBudgetUsd: 1, wallClockMs: 5000 } }));
    expect(signal!.aborted).toBe(true);
    expect(out).toMatchObject({ limitHit: "turns", exitSubtype: "factory_max_turns", turns: 4 });
  });
});

describe("turn counting", () => {
  const block = (id: string, kind: string) =>
    msg({ type: "assistant", session_id: "sess-1", parent_tool_use_id: null, message: { id, content: [{ type: kind }] } });

  it("counts blocks of one API response (same message id) as a single turn", async () => {
    // 3 responses, 7 assistant messages: text + tool calls per response.
    const blocks = [
      block("m1", "text"), block("m1", "tool_use"), block("m1", "tool_use"),
      block("m2", "text"), block("m2", "tool_use"),
      block("m3", "text"), block("m3", "tool_use"),
    ];
    const out = await runner(fakeQuery([init, ...blocks])).run(
      input({ limits: { maxTurns: 2, maxBudgetUsd: 1, wallClockMs: 5000 } }),
    );
    // 3 responses is the SDK's overshoot (limit + 1): no factory abort, and turns equals the response count.
    expect(out).toMatchObject({ limitHit: null, turns: 3 });
  });

  it("does not stop a session whose block count passes the limit but whose responses do not", async () => {
    const blocks = Array.from({ length: 20 }, (_, i) => block(`m${Math.floor(i / 4)}`, i % 4 ? "tool_use" : "text"));
    const out = await runner(fakeQuery([init, ...blocks, resultMsg({ num_turns: 5 })])).run(
      input({ limits: { maxTurns: 5, maxBudgetUsd: 1, wallClockMs: 5000 } }),
    );
    expect(out.limitHit).toBeNull();
    expect(out.turns).toBe(5);
  });

  it("aborts once distinct responses pass the limit plus slack", async () => {
    const blocks = Array.from({ length: 30 }, (_, i) => block(`m${Math.floor(i / 2)}`, "tool_use"));
    const query: QueryFn = async function* (params) {
      const signal = params.options!.abortController!.signal;
      yield init;
      yield renameResult();
      for (const b of blocks) {
        if (signal.aborted) return;
        yield b;
      }
    };
    const out = await runner(query).run(input({ limits: { maxTurns: 2, maxBudgetUsd: 1, wallClockMs: 5000 } }));
    expect(out).toMatchObject({ limitHit: "turns", turns: 4 });
  });
});

describe("structured output", () => {
  const schema = z.object({ verdict: z.enum(["pass", "fail"]), notes: z.string() });

  it("accepts a fenced json block that matches the schema", async () => {
    const text = 'All done.\n```json\n{"verdict":"pass","notes":"ok"}\n```';
    const out = await runner(fakeQuery([init, resultMsg({ result: text })])).run(input({ outputSchema: schema }));
    expect(out.output).toEqual({ ok: true, value: { verdict: "pass", notes: "ok" } });
  });

  it("prefers the SDK structured_output value", async () => {
    const out = await runner(fakeQuery([init, resultMsg({ structured_output: { verdict: "fail", notes: "x" } })])).run(
      input({ outputSchema: schema }),
    );
    expect(out.output).toEqual({ ok: true, value: { verdict: "fail", notes: "x" } });
  });

  it("passes the JSON schema to the SDK as outputFormat", async () => {
    const seen: { options?: Options } = {};
    await runner(fakeQuery([init, resultMsg()], seen)).run(input({ outputSchema: schema }));
    expect(seen.options!.outputFormat).toMatchObject({ type: "json_schema", schema: { type: "object" } });
  });

  it("reports a typed failure for a schema mismatch", async () => {
    const text = '```json\n{"verdict":"maybe"}\n```';
    const out = await runner(fakeQuery([init, resultMsg({ result: text })])).run(input({ outputSchema: schema }));
    expect(out.output).toMatchObject({ ok: false, kind: "schema_mismatch" });
  });

  it("reports a typed failure for unparseable json and for no json", async () => {
    const bad = await runner(fakeQuery([init, resultMsg({ result: "```json\n{nope\n```" })])).run(input({ outputSchema: schema }));
    expect(bad.output).toMatchObject({ ok: false, kind: "invalid_json" });
    const none = await runner(fakeQuery([init, resultMsg({ result: "no json here" })])).run(input({ outputSchema: schema }));
    expect(none.output).toMatchObject({ ok: false, kind: "missing" });
  });

  it("takes the last fenced block", () => {
    expect(extractFencedJson('```json\n{"a":1}\n```\ntext\n```json\n{"a":2}\n```')).toBe('{"a":2}\n');
  });
});

describe("structured output without a final result", () => {
  const outputSchema = z.object({ verdict: z.string(), notes: z.string() });
  const outputCall = (value: unknown) =>
    msg({
      type: "assistant",
      session_id: "sess-1",
      parent_tool_use_id: null,
      message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: STRUCTURED_OUTPUT_TOOL_NAME, input: value }] },
    });
  const GRACE_MS = 40;

  /** A query that returns its output, then keeps the session open (like a pending background task) until aborted. */
  function holdingQuery(value: unknown, spawned?: { pid?: number; bgPidFile: string }): QueryFn {
    return async function* (params) {
      const iterator = (params.prompt as AsyncIterable<SDKUserMessage>)[Symbol.asyncIterator]();
      await iterator.next();
      await iterator.next();
      if (spawned) {
        // Like the CLI's background shell tasks, the grandchild leads a process group of its own.
        const script = `const c = require("child_process").spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
          require("fs").writeFileSync(${JSON.stringify(spawned.bgPidFile)}, String(c.pid)); setInterval(() => {}, 1000);`;
        const child = params.options!.spawnClaudeCodeProcess!({
          command: process.execPath,
          args: ["-e", script],
          cwd: dir,
          env: process.env,
          signal: params.options!.abortController!.signal,
        });
        child.on("error", () => {});
        spawned.pid = (child as unknown as { pid?: number }).pid;
        while (!existsSync(spawned.bgPidFile)) await new Promise((r) => setTimeout(r, 10));
      }
      yield init;
      yield renameResult();
      yield outputCall(value);
      await new Promise<void>((resolve) => params.options!.abortController!.signal.addEventListener("abort", () => resolve()));
    };
  }

  it("ends the session after the grace period, keeps the output and kills the child and its background tasks", async () => {
    const spawned = { bgPidFile: join(dir, "bg.pid") } as { pid?: number; bgPidFile: string };
    const value = { verdict: "pass", notes: "ok" };
    const started = Date.now();
    const out = await new SdkSessionRunner({ store, query: holdingQuery(value, spawned), env: {}, outputGraceMs: GRACE_MS }).run(
      input({ outputSchema }),
    );
    expect(Date.now() - started).toBeGreaterThanOrEqual(GRACE_MS);
    expect(out).toMatchObject({
      exitSubtype: "factory_ended_after_output",
      limitHit: null,
      isError: false,
      error: null,
      output: { ok: true, value },
    });
    expect(store.listStepsInState("running")[0]!.exitSubtype).toBe("factory_ended_after_output");
    const bgPid = Number(readFileSync(spawned.bgPidFile, "utf8").trim());
    await new Promise((r) => setTimeout(r, 200));
    expect(() => process.kill(bgPid, 0)).toThrow();
    expect(() => process.kill(spawned.pid!, 0)).toThrow();
  });

  it("keeps the output and reports factory_ended_after_output when the wall clock fires during the grace period", async () => {
    const value = { verdict: "pass", notes: "ok" };
    const killed: number[] = [];
    const started = Date.now();
    const out = await new SdkSessionRunner({
      store,
      query: holdingQuery(value),
      env: {},
      outputGraceMs: 60_000,
      killProcessGroup: (pid) => killed.push(pid),
    }).run(input({ outputSchema, limits: { maxTurns: 20, maxBudgetUsd: 1, wallClockMs: 150 } }));
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(out).toMatchObject({ exitSubtype: "factory_ended_after_output", limitHit: null, isError: false, error: null, output: { ok: true, value } });
    expect(store.listStepsInState("running")[0]!.exitSubtype).toBe("factory_ended_after_output");
  });

  it("keeps the latest valid structured output when the session returns it more than once", async () => {
    const first = { verdict: "fail", notes: "first" };
    const second = { verdict: "pass", notes: "second" };
    const query: QueryFn = async function* (params) {
      const iterator = (params.prompt as AsyncIterable<SDKUserMessage>)[Symbol.asyncIterator]();
      await iterator.next();
      await iterator.next();
      yield init;
      yield renameResult();
      yield outputCall(first);
      yield outputCall({ verdict: 1 });
      yield outputCall(second);
      await new Promise<void>((resolve) => params.options!.abortController!.signal.addEventListener("abort", () => resolve()));
    };
    const out = await new SdkSessionRunner({ store, query, env: {}, outputGraceMs: GRACE_MS }).run(input({ outputSchema }));
    expect(out).toMatchObject({ exitSubtype: "factory_ended_after_output", output: { ok: true, value: second } });
  });

  it("does not end the session when the structured output fails the schema", async () => {
    const out = await new SdkSessionRunner({ store, query: holdingQuery({ verdict: 1 }), env: {}, outputGraceMs: GRACE_MS }).run(
      input({ outputSchema, limits: { maxTurns: 20, maxBudgetUsd: 1, wallClockMs: 200 } }),
    );
    expect(out).toMatchObject({ limitHit: "wall_clock", exitSubtype: "factory_wall_clock", isError: true });
  });

  it("still ends on the wall-clock limit when no structured output was returned", async () => {
    const query: QueryFn = async function* (params) {
      yield init;
      await new Promise<void>((resolve) => params.options!.abortController!.signal.addEventListener("abort", () => resolve()));
    };
    const out = await new SdkSessionRunner({ store, query, env: {}, outputGraceMs: GRACE_MS }).run(
      input({ outputSchema, limits: { maxTurns: 20, maxBudgetUsd: 1, wallClockMs: 150 } }),
    );
    expect(out).toMatchObject({ limitHit: "wall_clock", isError: true });
    expect(out.output).toBeUndefined();
  });

  it("keeps the grace-period end when the session sends a result after factory ended it", async () => {
    const value = { verdict: "pass", notes: "ok" };
    const query: QueryFn = async function* (params) {
      const iterator = (params.prompt as AsyncIterable<SDKUserMessage>)[Symbol.asyncIterator]();
      await iterator.next();
      await iterator.next();
      yield init;
      yield renameResult();
      yield outputCall(value);
      await new Promise<void>((resolve) => params.options!.abortController!.signal.addEventListener("abort", () => resolve()));
      yield resultMsg({ structured_output: value });
    };
    const out = await new SdkSessionRunner({ store, query, env: {}, outputGraceMs: GRACE_MS }).run(input({ outputSchema }));
    expect(out).toMatchObject({
      exitSubtype: "factory_ended_after_output",
      limitHit: null,
      isError: false,
      error: null,
      output: { ok: true, value },
    });
  });

  it("uses the normal result when it arrives inside the grace period", async () => {
    const value = { verdict: "pass", notes: "ok" };
    const query: QueryFn = async function* (params) {
      const iterator = (params.prompt as AsyncIterable<SDKUserMessage>)[Symbol.asyncIterator]();
      await iterator.next();
      await iterator.next();
      yield init;
      yield renameResult();
      yield outputCall(value);
      yield resultMsg({ structured_output: value });
      await new Promise((r) => setTimeout(r, GRACE_MS * 3));
    };
    const out = await new SdkSessionRunner({ store, query, env: {}, outputGraceMs: GRACE_MS }).run(input({ outputSchema }));
    expect(out).toMatchObject({ exitSubtype: "success", isError: false, output: { ok: true, value } });
  });
});

describe("an accepted submission without a final result", () => {
  const GRACE_MS = 40;
  const chatter = () =>
    msg({ type: "assistant", session_id: "sess-1", parent_tool_use_id: null, message: { id: "m1", content: [{ type: "text", text: "submitting" }] } });

  /** A query that yields one message after the rename, flips `state.accepted` when the tool would have answered, then stays open until aborted. */
  function submittingQuery(state: { accepted: boolean }, finalResult?: SDKMessage): QueryFn {
    return async function* (params) {
      const iterator = (params.prompt as AsyncIterable<SDKUserMessage>)[Symbol.asyncIterator]();
      await iterator.next();
      await iterator.next();
      yield init;
      yield renameResult();
      yield chatter();
      state.accepted = true;
      yield chatter();
      if (finalResult) {
        yield finalResult;
        return;
      }
      await new Promise<void>((resolve) => params.options!.abortController!.signal.addEventListener("abort", () => resolve()));
    };
  }

  it("ends the session after the grace period as a success with no output", async () => {
    const state = { accepted: false };
    const killed: number[] = [];
    const started = Date.now();
    const out = await new SdkSessionRunner({ store, query: submittingQuery(state), env: {}, outputGraceMs: GRACE_MS, killProcessGroup: (pid) => killed.push(pid) }).run(
      input({ isSubmissionAccepted: () => state.accepted }),
    );
    expect(Date.now() - started).toBeGreaterThanOrEqual(GRACE_MS);
    expect(out).toMatchObject({ exitSubtype: "factory_ended_after_output", limitHit: null, isError: false, error: null });
    expect(out.output).toBeUndefined();
    expect(store.listStepsInState("running")[0]!.exitSubtype).toBe("factory_ended_after_output");
  });

  it("ends it the same way when the wall clock fires after the acceptance", async () => {
    const state = { accepted: false };
    const out = await new SdkSessionRunner({ store, query: submittingQuery(state), env: {}, outputGraceMs: 60_000, killProcessGroup: () => {} }).run(
      input({ isSubmissionAccepted: () => state.accepted, limits: { maxTurns: 20, maxBudgetUsd: 1, wallClockMs: 150 } }),
    );
    expect(out).toMatchObject({ exitSubtype: "factory_ended_after_output", limitHit: null, isError: false });
    expect(out.output).toBeUndefined();
  });

  it("uses the normal result when it arrives inside the grace period", async () => {
    const state = { accepted: false };
    const out = await new SdkSessionRunner({ store, query: submittingQuery(state, resultMsg({ result: "done" })), env: {}, outputGraceMs: 60_000 }).run(
      input({ isSubmissionAccepted: () => state.accepted }),
    );
    expect(out).toMatchObject({ exitSubtype: "success", isError: false, resultText: "done" });
    expect(out.output).toBeUndefined();
  });

  it("leaves a session without the callback on the wall-clock limit", async () => {
    const state = { accepted: false };
    const out = await new SdkSessionRunner({ store, query: submittingQuery(state), env: {}, outputGraceMs: GRACE_MS }).run(
      input({ limits: { maxTurns: 20, maxBudgetUsd: 1, wallClockMs: 150 } }),
    );
    expect(out).toMatchObject({ exitSubtype: "factory_wall_clock", limitHit: "wall_clock", isError: true });
  });

  it("sends no output format when the call has no output schema", () => {
    const options = new SdkSessionRunner({ store, env: {} }).buildOptions(input({ isSubmissionAccepted: () => true }), new AbortController());
    expect(options.outputFormat).toBeUndefined();
  });
});
