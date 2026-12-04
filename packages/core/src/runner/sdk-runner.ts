import { spawn } from "node:child_process";
import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import type { Options, SDKMessage, SDKResultMessage, SDKUserMessage, SpawnOptions, SpawnedProcess } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { SessionMetrics, Store } from "../store/index.js";
import { FACTORY_TASK_OWNERSHIP_NOTICE } from "../guard/notice.js";
import { buildChildEnv } from "./env.js";
import { validateFinalOutput } from "./structured-output.js";
import { FACTORY_ABORTED_SUBTYPE, type FactoryLimit, SessionResult, SessionRunInput, SessionRunner, StructuredOutput } from "./types.js";

/** Setting sources every factory session loads (design section 7, decision 2026-11-28). */
export const SETTING_SOURCES: readonly ("project" | "user")[] = ["project", "user"];

/**
 * The SDK stops only after the turn that crosses maxTurns (num_turns reports limit + 1),
 * so factory's own turn abort fires one model response later than that.
 */
export const TURN_ABORT_SLACK = 1;

/** Prefix of the first prompt line. */
export const PROMPT_HEADER_PREFIX = "[factory]";

/** Slash command that sets the session's custom title (written as a custom-title transcript line). */
export const RENAME_COMMAND = "/rename";

/**
 * Settings passed to every factory session. Auto memory would write into the main
 * repo's memory folder, shared with the user's own sessions (design section 7).
 * Source: `autoMemoryEnabled` in the Agent SDK's Settings type (sdk.d.ts).
 */
export const SESSION_SETTINGS = { autoMemoryEnabled: false } as const;

export type QueryFn = (params: { prompt: string | AsyncIterable<SDKUserMessage>; options?: Options }) => AsyncIterable<SDKMessage>;

export interface SdkSessionRunnerDeps {
  store: Store;
  /** Replaceable for tests; defaults to the Agent SDK's query(). */
  query?: QueryFn;
  /** Environment the child allowlist is taken from; defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  now?: () => number;
}

export function buildPromptHeader(input: Pick<SessionRunInput, "taskId" | "step" | "title">): string {
  return `${PROMPT_HEADER_PREFIX} ${input.taskId} ${input.step}: ${input.title}\n\n${FACTORY_TASK_OWNERSHIP_NOTICE}`;
}

/** The session title for a step: `[factory] <task-id> <step>`. */
export function buildSessionTitle(input: Pick<SessionRunInput, "taskId" | "step">): string {
  return `${PROMPT_HEADER_PREFIX} ${input.taskId} ${input.step}`;
}

function userMessage(text: string): SDKUserMessage {
  return { type: "user", message: { role: "user", content: text }, parent_tool_use_id: null };
}

/**
 * Streaming prompt: a `/rename <title>` message (answered locally, no model turn),
 * then the step prompt. The stream stays open until `finished` resolves so the query
 * is not closed before the step's result.
 */
async function* titledPrompt(title: string, prompt: string, finished: Promise<void>): AsyncGenerator<SDKUserMessage> {
  yield userMessage(`${RENAME_COMMAND} ${title}`);
  yield userMessage(prompt);
  await finished;
}

/** Results expected on a titled query: the rename's, then the step's. */
const TITLED_RESULT_COUNT = 2;

/**
 * Spawns the claude child ourselves (the same way the SDK's default does) so the
 * pid is known the moment the process exists.
 */
function spawnWithPid(onPid: (pid: number) => void, onStderr: (data: string) => void) {
  return (options: SpawnOptions): SpawnedProcess => {
    const child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
      signal: options.signal,
    });
    child.stderr.on("data", (chunk: Buffer) => onStderr(chunk.toString()));
    if (child.pid !== undefined) onPid(child.pid);
    return child;
  };
}

function lastResult(message: SDKMessage): SDKResultMessage | null {
  return message.type === "result" ? message : null;
}

function sumUsage(result: SDKResultMessage): Required<Pick<SessionMetrics, "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheCreateTokens">> {
  const total = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreateTokens: 0 };
  for (const u of Object.values(result.modelUsage ?? {})) {
    total.inputTokens += u.inputTokens;
    total.outputTokens += u.outputTokens;
    total.cacheReadTokens += u.cacheReadInputTokens;
    total.cacheCreateTokens += u.cacheCreationInputTokens;
  }
  return total;
}

export class SdkSessionRunner implements SessionRunner {
  private readonly store: Store;
  private readonly query: QueryFn;
  private readonly env: NodeJS.ProcessEnv;
  private readonly now: () => number;

  constructor(deps: SdkSessionRunnerDeps) {
    this.store = deps.store;
    this.query = deps.query ?? (sdkQuery as unknown as QueryFn);
    this.env = deps.env ?? process.env;
    this.now = deps.now ?? Date.now;
  }

  /** The SDK options for one step. Exposed for tests. */
  buildOptions(input: SessionRunInput, abortController: AbortController, extra: Partial<Options> = {}): Options {
    const options: Options = {
      cwd: input.cwd,
      model: input.model,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      settingSources: [...SETTING_SOURCES],
      settings: { ...SESSION_SETTINGS },
      mcpServers: input.mcpServers ?? {},
      strictMcpConfig: true,
      env: buildChildEnv(this.env, input.extraEnvAllow),
      maxTurns: input.limits.maxTurns,
      maxBudgetUsd: input.limits.maxBudgetUsd,
      abortController,
      ...extra,
    };
    if (input.resumeSessionId) options.resume = input.resumeSessionId;
    if (input.tools) options.tools = input.tools;
    if (input.preToolUseHooks?.length) options.hooks = { PreToolUse: input.preToolUseHooks };
    if (input.outputSchema) {
      options.outputFormat = { type: "json_schema", schema: z.toJSONSchema(input.outputSchema, { target: "draft-7" }) as Record<string, unknown> };
    }
    return options;
  }

  async run<T = unknown>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    const { store, stepId } = { store: this.store, stepId: input.stepId };
    const startedAt = this.now();
    store.updateStep(stepId, {
      startedAt,
      model: input.model,
      settingSources: [...SETTING_SOURCES],
      ...(input.resumeSessionId ? { sessionId: input.resumeSessionId } : {}),
    });

    const abort = new AbortController();
    let limitHit: FactoryLimit | null = null;
    const stop = (limit: FactoryLimit): void => {
      if (limitHit) return;
      limitHit = limit;
      abort.abort();
    };
    let callerAborted = false;
    const onCallerAbort = (): void => {
      if (limitHit || callerAborted) return;
      callerAborted = true;
      abort.abort();
    };
    if (input.signal?.aborted) onCallerAbort();
    input.signal?.addEventListener("abort", onCallerAbort, { once: true });
    const timer = setTimeout(() => stop("wall_clock"), input.limits.wallClockMs);

    let sessionId: string | null = input.resumeSessionId ?? null;
    let turns = 0;
    let result: SDKResultMessage | null = null;
    let thrown: string | null = null;
    let stderrTail = "";

    const options = this.buildOptions(input, abort, {
      spawnClaudeCodeProcess: spawnWithPid(
        (pid) => store.recordSessionMetrics(stepId, { childPid: pid }),
        (data) => {
          stderrTail = (stderrTail + data).slice(-STDERR_TAIL_CHARS);
        },
      ),
    });
    const prompt = `${buildPromptHeader(input)}\n\n${input.prompt}`;
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const stream = titledPrompt(buildSessionTitle(input), prompt, finished);
    let resultsSeen = 0;
    let lastResponseId: string | null = null;

    try {
      for await (const message of this.query({ prompt: stream, options })) {
        if ("session_id" in message && typeof message.session_id === "string" && message.session_id !== sessionId) {
          sessionId = message.session_id;
          store.recordSessionMetrics(stepId, { sessionId });
        }
        if (message.type === "system" && message.subtype === "init") {
          store.recordSessionMetrics(stepId, { authSource: message.apiKeySource });
        }
        if (message.type === "result") {
          resultsSeen += 1;
          if (resultsSeen >= TITLED_RESULT_COUNT) finish();
        }
        // Assistant messages before the first result belong to the /rename command.
        if (message.type === "assistant" && message.parent_tool_use_id === null && resultsSeen >= 1) {
          // The SDK sends one assistant message per content block; blocks of one API response share an id.
          const responseId = message.message?.id;
          if (!responseId || responseId !== lastResponseId) {
            turns += 1;
            if (turns > input.limits.maxTurns + TURN_ABORT_SLACK) stop("turns");
          }
          lastResponseId = responseId || null;
        }
        input.onMessage?.(message);
        const messageResult = lastResult(message);
        if (messageResult) {
          // The first result answers /rename and is not the step's outcome.
          if (resultsSeen >= TITLED_RESULT_COUNT) result = messageResult;
        }
      }
    } catch (e) {
      thrown = e instanceof Error ? e.message : String(e);
    } finally {
      finish();
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onCallerAbort);
    }

    const endedAt = this.now();
    const limit = limitHit as FactoryLimit | null;
    const aborted = callerAborted && !limit && result === null;
    const exitSubtype = limit
      ? `factory_${limit === "turns" ? "max_turns" : "wall_clock"}`
      : aborted
        ? FACTORY_ABORTED_SUBTYPE
        : (result?.subtype ?? "error_no_result");
    const resultText = result && result.subtype === "success" ? result.result : null;
    const isError = limit !== null || aborted || result === null || result.subtype !== "success" || result.is_error;
    const error = limit
      ? `factory limit hit: ${limit}`
      : aborted
        ? "session aborted by factory"
        : result === null
        ? (thrown ?? "query ended without a result message") + (stderrTail ? `\n${stderrTail}` : "")
        : result.subtype !== "success"
          ? (result.errors?.join("\n") || result.subtype)
          : result.is_error
            ? (result.result || "result flagged as error")
            : null;

    // An aborted session keeps its child pid so orphan cleanup can confirm the process is gone.
    const metrics: SessionMetrics = aborted ? { exitSubtype } : { childPid: null, exitSubtype };
    if (sessionId) metrics.sessionId = sessionId;
    if (result) {
      Object.assign(metrics, sumUsage(result), {
        turns: result.num_turns,
        durationMs: result.duration_ms,
        durationApiMs: result.duration_api_ms,
        costUsd: result.total_cost_usd,
      });
    } else {
      metrics.turns = turns;
      metrics.durationMs = endedAt - startedAt;
    }
    store.recordSessionMetrics(stepId, metrics);
    store.updateStep(stepId, { endedAt, error });

    let output: StructuredOutput<T> | undefined;
    if (input.outputSchema && result && !limit) {
      output =
        result.subtype === "error_max_structured_output_retries"
          ? { ok: false, kind: "sdk_retries_exhausted", message: "SDK gave up retrying structured output" }
          : result.subtype === "success"
            ? validateFinalOutput(input.outputSchema, result.structured_output, resultText)
            : undefined;
    }

    return {
      sessionId,
      exitSubtype,
      limitHit: limit,
      isError,
      error,
      resultText,
      turns: result?.num_turns ?? turns,
      costUsd: result?.total_cost_usd ?? null,
      ...(output ? { output } : {}),
    };
  }
}

const STDERR_TAIL_CHARS = 2000;
