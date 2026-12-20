import type { SessionResult, SessionRunInput } from "../runner/types.js";
import { OPERATOR_QUESTION_SERVER, SUBMIT_REPORT_TOOL } from "./constants.js";

type RegisteredTools = Record<string, { handler: (args: unknown, extra: unknown) => Promise<{ content: { text: string }[] }> }>;

/** Calls the submit_report tool of the factory MCP server a step was given, as the agent would, and returns the parsed answer. */
export async function callSubmitReport(input: SessionRunInput, candidate: unknown): Promise<{ accepted: boolean; attempt: string; remaining: number; message: string; errors?: { path: string; reason: string; guidance: string }[] }> {
  const server = input.mcpServers?.[OPERATOR_QUESTION_SERVER] as unknown as { instance: { _registeredTools: RegisteredTools } };
  const result = await server.instance._registeredTools[SUBMIT_REPORT_TOOL]!.handler(candidate, {});
  return JSON.parse(result.content[0]!.text);
}

/** For fake runners: a verify result's `output` stands for the report the agent hands in through submit_report. */
export async function submitVerifyOutput(input: SessionRunInput, result: SessionResult): Promise<void> {
  if (input.step === "verify" && result.output?.ok === true) await callSubmitReport(input, result.output.value);
}
