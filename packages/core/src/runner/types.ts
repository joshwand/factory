import type { HookCallbackMatcher, McpServerConfig, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { z } from "zod";

export type { HookCallbackMatcher, McpServerConfig, SDKMessage };

export interface SessionLimits {
  /** Passed to the SDK; factory also aborts once the turn count passes it by TURN_ABORT_SLACK. */
  maxTurns: number;
  /** Passed to the SDK as maxBudgetUsd. */
  maxBudgetUsd: number;
  /** Factory aborts the query after this many milliseconds. */
  wallClockMs: number;
}

/** Limits factory enforces itself, as opposed to limits the SDK reports. */
export type FactoryLimit = "wall_clock" | "turns";

/** exitSubtype of a session the caller stopped through SessionRunInput.signal. */
export const FACTORY_ABORTED_SUBTYPE = "factory_aborted";

/**
 * exitSubtype of a session that returned its structured output but sent no final result within the grace
 * period (or the wall-clock limit fired in that window), so factory ended it (and its background tasks) and kept the output.
 */
export const FACTORY_ENDED_AFTER_OUTPUT_SUBTYPE = "factory_ended_after_output";

export interface SessionRunInput<T = unknown> {
  /** Step row that session identity and metrics are recorded on. */
  stepId: number;
  taskId: string;
  /** Step name used in the first prompt line, such as "implement". */
  step: string;
  title: string;
  /** Prompt body that follows the `[factory]` header line. */
  prompt: string;
  cwd: string;
  model: string;
  resumeSessionId?: string;
  limits: SessionLimits;
  /** MCP servers for this step. Default none; user and connector servers never load. */
  mcpServers?: Record<string, McpServerConfig>;
  /** Environment variable names passed through in addition to the base allowlist. */
  extraEnvAllow?: readonly string[];
  /** Restricts the built-in tools; omitted means the SDK default set. */
  tools?: string[];
  /** Schema for the structured final output; omitted means the result text is free-form. */
  outputSchema?: z.ZodType<T>;
  /** PreToolUse hooks (the guard hook comes from the guardrails task). */
  preToolUseHooks?: HookCallbackMatcher[];
  /** When it fires the runner aborts the query and reports exitSubtype `factory_aborted`. */
  signal?: AbortSignal;
  /**
   * Says whether the caller has accepted a result through a tool (verify's `submit_report`). Checked on each
   * message after the rename result; once true the runner starts the grace period that ends a session which
   * sends no final result, and returns it as a success with no `output`.
   */
  isSubmissionAccepted?: () => boolean;
  /** Receives every SDK message as it streams, for live state tracking. */
  onMessage?: (message: SDKMessage) => void;
}

export type StructuredOutputFailureKind = "missing" | "invalid_json" | "schema_mismatch" | "sdk_retries_exhausted";

export interface StructuredOutputFailure {
  kind: StructuredOutputFailureKind;
  message: string;
}

export type StructuredOutput<T> = { ok: true; value: T } | ({ ok: false } & StructuredOutputFailure);

export interface SessionResult<T = unknown> {
  sessionId: string | null;
  /** SDK result subtype, or `factory_wall_clock` / `factory_max_turns` when factory aborted, `factory_aborted` when the caller's signal fired, or `factory_ended_after_output` when factory ended a session that had already returned its output or whose caller had accepted a submission. */
  exitSubtype: string;
  /** Set when factory aborted the query because its own limit was crossed. */
  limitHit: FactoryLimit | null;
  /** True when the session ended without a successful result. */
  isError: boolean;
  error: string | null;
  resultText: string | null;
  turns: number;
  costUsd: number | null;
  /** Present when the input carried an outputSchema and the session produced a result. */
  output?: StructuredOutput<T>;
}

export interface SessionRunner {
  run<T = unknown>(input: SessionRunInput<T>): Promise<SessionResult<T>>;
}
