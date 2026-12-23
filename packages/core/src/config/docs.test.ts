import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { globalConfigSchema, projectConfigSchema } from "./index.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const DOC_PATH = path.join(REPO_ROOT, "docs", "configuration.md");
const GLOBAL_EXAMPLE_HEADING = "## Complete config.yml example";
const PROJECT_EXAMPLE_HEADING = "## Complete factory.yml example";

/** Every settable field of the global config.yml, as dotted paths. */
const GLOBAL_FIELD_PATHS = [
  "projects",
  "webPort",
  "concurrencyLimit",
  "restartOnNewBuild",
  "models.implement",
  "models.review",
  "models.verify",
  "models.plan",
  "budgets.perRunUsd",
  "budgets.perStepTurns",
  "budgets.perStepMinutes",
];

/** Every settable field of a project's factory.yml, as dotted paths. */
const PROJECT_FIELD_PATHS = [
  "statusMap.ready",
  "statusMap.active",
  "statusMap.review",
  "statusMap.done",
  "trigger.assignee",
  "trigger.status",
  "baseBranch",
  "featureBranch.optOutLabel",
  "concurrencyLimit",
  "models.implement",
  "models.review",
  "models.verify",
  "models.plan",
  "budgets.perRunUsd",
  "budgets.perStepTurns",
  "budgets.perStepMinutes",
  "review.maxFixRounds",
  "worktree.copyFiles",
  "worktree.setup",
  "worktree.envAllow",
  "verify.tests",
  "verify.app.start",
  "verify.app.url",
  "verify.app.instructions",
  "verify.liveCheckUsd",
  "steps.implement.mcp.allow",
  "steps.implement.mcp.deny",
  "steps.verify.mcp.allow",
  "steps.verify.mcp.deny",
];

const doc = readFileSync(DOC_PATH, "utf8");

function exampleAfter(heading: string): unknown {
  const start = doc.indexOf(heading);
  expect(start, `heading ${heading}`).toBeGreaterThanOrEqual(0);
  const match = /```yaml\n([\s\S]*?)```/.exec(doc.slice(start));
  expect(match, `yaml block after ${heading}`).not.toBeNull();
  return parse(match![1]!);
}

/** Dotted paths of every leaf (scalar or list) in a parsed document. */
function leafPaths(value: unknown, prefix = ""): string[] {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([k, v]) => leafPaths(v, prefix ? `${prefix}.${k}` : k));
  }
  return [prefix];
}

describe("docs/configuration.md", () => {
  it("has a global example that passes the schema and sets every field", () => {
    const example = exampleAfter(GLOBAL_EXAMPLE_HEADING);
    expect(() => globalConfigSchema.parse(example)).not.toThrow();
    expect(leafPaths(example).sort()).toEqual([...GLOBAL_FIELD_PATHS].sort());
  });

  it("has a project example that passes the schema and sets every field", () => {
    const example = exampleAfter(PROJECT_EXAMPLE_HEADING);
    expect(() => projectConfigSchema.parse(example)).not.toThrow();
    expect(leafPaths(example).sort()).toEqual([...PROJECT_FIELD_PATHS].sort());
  });

  it("covers every top-level and nested key the schemas define", () => {
    const globalKeys = Object.keys(globalConfigSchema.shape);
    const projectKeys = Object.keys(projectConfigSchema.shape);
    for (const key of globalKeys) expect(GLOBAL_FIELD_PATHS.some((p) => p.split(".")[0] === key), key).toBe(true);
    for (const key of projectKeys) expect(PROJECT_FIELD_PATHS.some((p) => p.split(".")[0] === key), key).toBe(true);
  });

  it.each([...new Set([...GLOBAL_FIELD_PATHS, ...PROJECT_FIELD_PATHS])])("mentions %s in backticks", (fieldPath) => {
    expect(doc.includes(`\`${fieldPath}\``)).toBe(true);
  });
});
