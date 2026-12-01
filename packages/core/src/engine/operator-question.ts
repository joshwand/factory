import { createSdkMcpServer, tool, type SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { McpServerConfig } from "../runner/types.js";
import {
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
export function createQuestionCollector(): QuestionCollector {
  const questions: string[] = [];
  const askOperator = tool(OPERATOR_QUESTION_TOOL, OPERATOR_QUESTION_TOOL_DESCRIPTION, askOperatorShape, async ({ question }) => {
    questions.push(question);
    return { content: [{ type: "text" as const, text: OPERATOR_QUESTION_RECORDED_TEXT }] };
  });
  const server = createSdkMcpServer({ name: OPERATOR_QUESTION_SERVER, tools: [askOperator], alwaysLoad: true });
  return { questions, mcpServers: { [OPERATOR_QUESTION_SERVER]: server }, askOperator };
}
