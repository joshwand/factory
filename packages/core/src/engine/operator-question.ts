import { createSdkMcpServer, tool, type SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { McpServerConfig } from "../runner/types.js";
import { saveCheck, SaveCheckError, type SaveCheckOptions } from "./check-log.js";
import {
  SAVE_CHECK_COMMAND_DESCRIPTION,
  SAVE_CHECK_LOG_DESCRIPTION,
  SAVE_CHECK_TOOL,
  SAVE_CHECK_TOOL_DESCRIPTION,
  OPERATOR_QUESTION_ARG_DESCRIPTION,
  OPERATOR_QUESTION_RECORDED_TEXT,
  OPERATOR_QUESTION_SERVER,
  OPERATOR_QUESTION_TOOL,
  OPERATOR_QUESTION_TOOL_DESCRIPTION,
} from "./constants.js";

const askOperatorShape = { question: z.string().describe(OPERATOR_QUESTION_ARG_DESCRIPTION) };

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
export function createQuestionCollector(saveCheckOptions?: SaveCheckOptions): QuestionCollector {
  const questions: string[] = [];
  const askOperator = tool(OPERATOR_QUESTION_TOOL, OPERATOR_QUESTION_TOOL_DESCRIPTION, askOperatorShape, async ({ question }) => {
    questions.push(question);
    return { content: [{ type: "text" as const, text: OPERATOR_QUESTION_RECORDED_TEXT }] };
  });
  const tools: SdkMcpToolDefinition<any>[] = [askOperator];
  if (saveCheckOptions) tools.push(saveCheckTool(saveCheckOptions));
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
