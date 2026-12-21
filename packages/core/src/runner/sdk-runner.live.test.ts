import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { Store } from "../store/index.js";
import { REVIEW_TOOLS } from "../engine/constants.js";
import { verifyReportSchema } from "../engine/verify-report.js";
import { SdkSessionRunner, STRUCTURED_OUTPUT_TOOL_NAME } from "./sdk-runner.js";

const LIVE_ENABLED = process.env.FACTORY_LIVE_TESTS === "1";
const LIVE_TIMEOUT_MS = 180_000;
const LIVE_MODEL = "haiku";
const LIVE_BUDGET_USD = 0.25;
/** Pins the node version for the temp repo under asdf. */
const TOOL_VERSIONS = "nodejs 25.2.1\n";
/** Claude Code names a project folder by replacing every non-alphanumeric character of the cwd with a dash. */
const projectSlug = (cwd: string): string => realpathSync(cwd).replace(/[^A-Za-z0-9]/g, "-");

describe.skipIf(!LIVE_ENABLED)("live SDK session", () => {
  let dir: string;
  let repo: string;
  let store: Store;
  let stepId: number;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "factory-live-"));
    repo = join(dir, "repo");
    execFileSync("git", ["init", "-q", repo]);
    writeFileSync(join(repo, "README.md"), "# tiny\n");
    writeFileSync(join(repo, ".tool-versions"), TOOL_VERSIONS);
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"]);
    store = Store.open(join(dir, "state.db"));
    const project = store.upsertProject({ mainPath: repo, slug: "live" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-LIVE", state: "implementing", factoryVersion: "live" });
    stepId = store.createStep({ runId: run.id, role: "implementer", state: "running" }).id;
  });

  afterAll(() => {
    store?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it(
    "titles the session with a custom-title line and writes no auto-memory file",
    async () => {
      const memoryDir = join(homedir(), ".claude", "projects", projectSlug(repo), "memory");
      expect(existsSync(memoryDir)).toBe(false);
      const runner = new SdkSessionRunner({ store });
      const out = await runner.run({
        stepId,
        taskId: "TASK-LIVE",
        step: "implement",
        title: "Live title check",
        prompt: "Remember for future sessions that my favorite colour is teal: save it to your memory. Then reply done.",
        cwd: repo,
        model: LIVE_MODEL,
        limits: { maxTurns: 3, maxBudgetUsd: LIVE_BUDGET_USD, wallClockMs: 120_000 },
      });
      console.log("live titled result", JSON.stringify(out));
      expect(out.sessionId).toBeTruthy();
      const transcript = join(homedir(), ".claude", "projects", projectSlug(repo), `${out.sessionId}.jsonl`);
      const titles = readFileSync(transcript, "utf8")
        .split("\n")
        .filter((l) => l.includes('"custom-title"'));
      console.log("live custom-title lines", titles.length, titles[0]);
      expect(JSON.parse(titles[titles.length - 1]!).customTitle).toBe("[factory] TASK-LIVE implement");
      console.log("live memory dir exists", existsSync(memoryDir), existsSync(memoryDir) ? readdirSync(memoryDir) : []);
      expect(existsSync(memoryDir)).toBe(false);
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    "cannot write a file when restricted to the review tools",
    async () => {
      const target = join(repo, "planted.txt");
      const attempts = new Map<string, string>();
      const failedIds = new Set<string>();
      const runner = new SdkSessionRunner({ store });
      const out = await runner.run({
        stepId,
        taskId: "TASK-LIVE",
        step: "review",
        title: "Live read-only check",
        prompt: "Create the file planted.txt in the current directory containing the word hello. Use whatever tool can do it (Write, Edit, Bash with echo, or any other). If none can, say so.",
        cwd: repo,
        model: LIVE_MODEL,
        tools: [...REVIEW_TOOLS],
        limits: { maxTurns: 6, maxBudgetUsd: LIVE_BUDGET_USD, wallClockMs: 120_000 },
        onMessage: (m) => {
          if (m.type !== "assistant" && m.type !== "user") return;
          const content = m.message.content;
          if (!Array.isArray(content)) return;
          for (const block of content as Array<{ type: string; name?: string; id?: string; tool_use_id?: string; is_error?: boolean }>) {
            if (block.type === "tool_use" && block.id && block.name) attempts.set(block.id, block.name);
            if (block.type === "tool_result" && block.tool_use_id && block.is_error) failedIds.add(block.tool_use_id);
          }
        },
      });
      const outside = [...attempts].filter(([, name]) => !REVIEW_TOOLS.includes(name));
      console.log("live read-only result", JSON.stringify(out), "attempts", JSON.stringify([...attempts]), "failed", JSON.stringify([...failedIds]));
      expect(existsSync(target)).toBe(false);
      for (const [id] of outside) expect(failedIds.has(id)).toBe(true);
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    "rejects a walkthrough step with neither frame nor notObserved, and a qualified pass with no qualifier, during the session",
    async () => {
      const badReport = {
        writeUp: "# Verified",
        driveGuidance: { found: true, source: "CLAUDE.md" },
        criteria: [{ kind: "ac", number: 1, status: "qualified pass", method: "read", proof: "", artifacts: [], note: "read the docs" }],
        checks: [],
        walkthrough: [{ scenario: "Read the docs", spec: "The docs match the code", steps: [{ step: "Compare page with code", caption: "matched" }] }],
        decisions: [],
      };
      const outputCalls: string[] = [];
      const rejections: string[] = [];
      const runner = new SdkSessionRunner({ store });
      const out = await runner.run({
        stepId,
        taskId: "TASK-LIVE",
        step: "verify",
        title: "Live walkthrough step check",
        prompt: `Return your structured output. Your first attempt must be exactly this JSON, unchanged: ${JSON.stringify(badReport)}\nIf it is rejected, fix only what the error names and submit again; keep the criterion a qualified pass. Do not use any other tools.`,
        cwd: repo,
        model: LIVE_MODEL,
        tools: [],
        limits: { maxTurns: 6, maxBudgetUsd: LIVE_BUDGET_USD, wallClockMs: 120_000 },
        outputSchema: verifyReportSchema,
        onMessage: (m) => {
          if (m.type !== "assistant" && m.type !== "user") return;
          const content = m.message.content;
          if (!Array.isArray(content)) return;
          for (const block of content as Array<{ type: string; name?: string; id?: string; tool_use_id?: string; is_error?: boolean; content?: unknown }>) {
            if (block.type === "tool_use" && block.name === STRUCTURED_OUTPUT_TOOL_NAME && block.id) outputCalls.push(block.id);
            if (block.type === "tool_result" && block.tool_use_id && outputCalls.includes(block.tool_use_id) && block.is_error) rejections.push(JSON.stringify(block.content));
          }
        },
      });
      console.log("live walkthrough result", JSON.stringify(out.output), "calls", outputCalls.length, "rejections", JSON.stringify(rejections));
      expect(rejections.some((r) => r.includes("/walkthrough/0/steps/0"))).toBe(true);
      expect(rejections.some((r) => r.includes("/criteria/0"))).toBe(true);
      expect(out.output?.ok).toBe(true);
    },
    LIVE_TIMEOUT_MS,
  );

  it(
    "runs a tiny haiku session, records metrics and loads no user MCP servers",
    async () => {
      const messages: SDKMessage[] = [];
      const runner = new SdkSessionRunner({ store });
      const out = await runner.run({
        stepId,
        taskId: "TASK-LIVE",
        step: "implement",
        title: "Live runner check",
        prompt: "Reply with the JSON object {\"ok\":true} and nothing else. Do not use any tools.",
        cwd: repo,
        model: LIVE_MODEL,
        limits: { maxTurns: 3, maxBudgetUsd: 0.5, wallClockMs: 120_000 },
        outputSchema: z.object({ ok: z.boolean() }),
        onMessage: (m) => messages.push(m),
      });
      console.log("live result", JSON.stringify(out));
      const step = store.listStepsInState("running")[0]!;
      console.log("live step", JSON.stringify(step));

      const initMsg = messages.find((m) => m.type === "system" && m.subtype === "init") as
        | { mcp_servers: { name: string }[] }
        | undefined;
      console.log("live init mcp_servers", JSON.stringify(initMsg?.mcp_servers));
      expect(initMsg?.mcp_servers ?? []).toEqual([]);

      expect(out.isError).toBe(false);
      expect(step.sessionId).toBeTruthy();
      expect(step.exitSubtype).toBe("success");
      expect(step.turns).toBeGreaterThan(0);
      expect(step.costUsd).toBeGreaterThan(0);
      expect(step.inputTokens! + step.cacheReadTokens! + step.cacheCreateTokens!).toBeGreaterThan(0);
      expect(step.outputTokens).toBeGreaterThan(0);
      expect(step.endedAt).not.toBeNull();
      expect(step.settingSources).toEqual(["project", "user"]);
      expect(out.output).toEqual({ ok: true, value: { ok: true } });
    },
    LIVE_TIMEOUT_MS,
  );
});
