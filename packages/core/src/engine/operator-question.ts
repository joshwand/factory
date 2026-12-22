import { createSdkMcpServer, tool, type SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { outputJsonSchema } from "../runner/structured-output.js";
import type { McpServerConfig } from "../runner/types.js";
import { saveCheck, SaveCheckError, type SaveCheckOptions } from "./check-log.js";
import {
  SAVE_CHECK_COMMAND_DESCRIPTION,
  SAVE_CHECK_LOG_DESCRIPTION,
  SAVE_CHECK_TOOL,
  SAVE_CHECK_TOOL_DESCRIPTION,
  SUBMIT_REPORT_FIELD_NOTE,
  SUBMIT_REPORT_TOOL,
  SUBMIT_REPORT_TOOL_DESCRIPTION,
  OPERATOR_QUESTION_ARG_DESCRIPTION,
  OPERATOR_QUESTION_RECORDED_TEXT,
  OPERATOR_QUESTION_SERVER,
  OPERATOR_QUESTION_TOOL,
  OPERATOR_QUESTION_TOOL_DESCRIPTION,
} from "./constants.js";
import { verifyReportSchema } from "./verify-report.js";

const askOperatorShape = { question: z.string().describe(OPERATOR_QUESTION_ARG_DESCRIPTION) };

/**
 * What a submit_report call does: takes the arguments the agent sent (the candidate report, unvalidated)
 * and returns the text the tool answers with. Calls of one collector run one at a time.
 */
export type SubmitReportHandler = (candidate: unknown) => Promise<string>;

/** Options of the collector besides save_check's. */
export interface QuestionCollectorOptions {
  /** Adds the `submit_report` tool, backed by this handler. */
  submitReport?: SubmitReportHandler;
}

/** Collects the questions an agent asks during one step through the factory MCP server. */
export interface QuestionCollector {
  /** Questions in the order they were asked. */
  readonly questions: string[];
  /** Value for SessionRunInput.mcpServers. */
  readonly mcpServers: Record<string, McpServerConfig>;
  /** The `ask_operator` tool definition behind the server. */
  readonly askOperator: SdkMcpToolDefinition<typeof askOperatorShape>;
}

/**
 * Builds a per-step collector and the in-process MCP server whose `ask_operator` tool fills it.
 * The server is always loaded, so the tool is in the agent's first prompt instead of deferred behind tool search.
 */
export function createQuestionCollector(saveCheckOptions?: SaveCheckOptions, options: QuestionCollectorOptions = {}): QuestionCollector {
  const questions: string[] = [];
  const askOperator = tool(OPERATOR_QUESTION_TOOL, OPERATOR_QUESTION_TOOL_DESCRIPTION, askOperatorShape, async ({ question }) => {
    questions.push(question);
    return { content: [{ type: "text" as const, text: OPERATOR_QUESTION_RECORDED_TEXT }] };
  });
  const tools: SdkMcpToolDefinition<any>[] = [askOperator];
  if (saveCheckOptions) tools.push(saveCheckTool(saveCheckOptions));
  if (options.submitReport) tools.push(submitReportTool(options.submitReport));
  const server = createSdkMcpServer({ name: OPERATOR_QUESTION_SERVER, tools, alwaysLoad: true });
  return { questions, mcpServers: { [OPERATOR_QUESTION_SERVER]: server }, askOperator };
}

const saveCheckShape = {
  command: z.string().min(1).describe(SAVE_CHECK_COMMAND_DESCRIPTION),
  log: z.string().min(1).describe(SAVE_CHECK_LOG_DESCRIPTION),
};

/** The `save_check` tool: runs the command in the step's worktree and writes its log, with command and exit code, to the evidence folder. */
function saveCheckTool(options: SaveCheckOptions): SdkMcpToolDefinition<typeof saveCheckShape> {
  return tool(SAVE_CHECK_TOOL, SAVE_CHECK_TOOL_DESCRIPTION, saveCheckShape, async ({ command, log }) => {
    try {
      const result = await saveCheck(command, log, options);
      const code = result.exitCode === null ? "none" : String(result.exitCode);
      return { content: [{ type: "text" as const, text: `exit code: ${code}${result.timedOut ? " (timed out)" : ""}; log saved as ${result.log}` }] };
    } catch (err) {
      if (!(err instanceof SaveCheckError)) throw err;
      return { isError: true, content: [{ type: "text" as const, text: `not run: ${err.message}` }] };
    }
  });
}

/**
 * The shape the SDK advertises for `submit_report`: one entry per top-level field of the verify report,
 * carrying that field's JSON Schema so the model sees the real structure. Each entry accepts any value
 * and is optional, because the SDK checks arguments before the handler runs and would reject a bad call
 * with an error that has no field paths and is not counted. Factory's own validation does that checking.
 */
function submitReportShape(): Record<string, z.ZodType> {
  const properties = (outputJsonSchema(verifyReportSchema).properties ?? {}) as Record<string, Record<string, unknown>>;
  const shape: Record<string, z.ZodType> = {};
  for (const [field, schema] of Object.entries(properties)) {
    shape[field] = z
      .any()
      .optional()
      .meta({ ...schema, description: [schema.description, SUBMIT_REPORT_FIELD_NOTE].filter((t) => typeof t === "string").join(" ") });
  }
  return shape;
}

/** The `submit_report` tool. Calls run through one promise chain, so two calls at once cannot both pass the count or the acceptance check. */
function submitReportTool(handler: SubmitReportHandler): SdkMcpToolDefinition<any> {
  let chain: Promise<unknown> = Promise.resolve();
  return tool(SUBMIT_REPORT_TOOL, SUBMIT_REPORT_TOOL_DESCRIPTION, submitReportShape(), async (args) => {
    const answer = chain.then(() => handler(args));
    chain = answer.catch(() => undefined);
    return { content: [{ type: "text" as const, text: await answer }] };
  });
}
