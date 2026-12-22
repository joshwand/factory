import { z } from "zod";
import type { StructuredOutput } from "./types.js";

/** JSON Schema draft factory converts output schemas to for the SDK's structured output. */
export const OUTPUT_JSON_SCHEMA_TARGET = "draft-7";

/**
 * The JSON Schema the SDK enforces on a session's structured output. Zod refinements do not appear in it,
 * so a rule the agent must meet during the session has to be written as plain schema structure.
 */
export function outputJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { target: OUTPUT_JSON_SCHEMA_TARGET }) as Record<string, unknown>;
}

/** Matches a fenced json block; the last one in the text wins. */
const JSON_FENCE = /```json[^\S\n]*\n([\s\S]*?)```/g;

/** Last fenced json block in the text, or null. */
export function extractFencedJson(text: string): string | null {
  let last: string | null = null;
  for (const match of text.matchAll(JSON_FENCE)) last = match[1]!;
  return last;
}

/**
 * Validates the final output of a session. The SDK's structured output value is
 * used when present; otherwise the last fenced json block of the result text.
 */
export function validateFinalOutput<T>(
  schema: z.ZodType<T>,
  structured: unknown,
  resultText: string | null,
): StructuredOutput<T> {
  let candidate: unknown = structured;
  if (candidate === undefined || candidate === null) {
    const fenced = resultText ? extractFencedJson(resultText) : null;
    if (fenced === null) {
      return { ok: false, kind: "missing", message: "final result has no structured output and no fenced json block" };
    }
    try {
      candidate = JSON.parse(fenced);
    } catch (e) {
      return { ok: false, kind: "invalid_json", message: `fenced json block does not parse: ${(e as Error).message}` };
    }
  }
  const parsed = schema.safeParse(candidate);
  if (parsed.success) return { ok: true, value: parsed.data };
  return { ok: false, kind: "schema_mismatch", message: parsed.error.message };
}
