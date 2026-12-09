import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { labelPreviousRunPlans, mergeRunPlan } from "../backlog/plan.js";
import {
  buildPlanPrompt,
  isWorktreeRelativePath,
  PLAN_OUTPUT_INSTRUCTION,
  VERIFICATION_METHODS,
  VERIFICATION_METHODS_HEADING,
  VERIFICATION_SCENARIOS_HEADING,
  missingContextPaths,
  planOutputSchema,
  taskPlanDigest,
} from "./plan.js";

const validPlan = {
  implementationPlan: "1. change it",
  verificationPlan: "### AC1\nwill test",
  context: [{ path: "src/a.ts", why: "the code" }],
  existingPlan: { verdict: "none", reason: "no plan yet" },
};

describe("planOutputSchema", () => {
  it("accepts a complete plan", () => {
    expect(planOutputSchema.safeParse(validPlan).success).toBe(true);
  });

  it.each(["implementationPlan", "verificationPlan", "context", "existingPlan"])("rejects a plan without %s", (field) => {
    const { [field]: _removed, ...rest } = validPlan as Record<string, unknown>;
    expect(planOutputSchema.safeParse(rest).success).toBe(false);
  });

  it("rejects an unknown verdict and an empty reason", () => {
    expect(planOutputSchema.safeParse({ ...validPlan, existingPlan: { verdict: "maybe", reason: "x" } }).success).toBe(false);
    expect(planOutputSchema.safeParse({ ...validPlan, existingPlan: { verdict: "sufficient", reason: "" } }).success).toBe(false);
  });

  it("accepts an empty context list only with an explanation", () => {
    expect(planOutputSchema.safeParse({ ...validPlan, context: [] }).success).toBe(false);
    expect(planOutputSchema.safeParse({ ...validPlan, context: [], contextEmptyReason: "   " }).success).toBe(false);
    expect(planOutputSchema.safeParse({ ...validPlan, context: [], contextEmptyReason: "a new file only" }).success).toBe(true);
  });

  it.each(["/etc/passwd", "../outside", "a/../../outside", "..", ".", "", "~/x", "C:\\x", "a\\b", "C:/x"])("rejects the context path %j", (bad) => {
    expect(planOutputSchema.safeParse({ ...validPlan, context: [{ path: bad, why: "x" }] }).success).toBe(false);
  });

  it.each(["src/a.ts", "a/../b.ts", "./a.ts", "docs", "~name/x"])("accepts the context path %j", (good) => {
    expect(isWorktreeRelativePath(good)).toBe(true);
  });
});

describe("missingContextPaths", () => {
  let dir: string;
  let outside: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "factory-plan-wt-"));
    outside = await mkdtemp(join(tmpdir(), "factory-plan-out-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it("lists paths that do not exist or resolve outside the worktree, and none that are inside", async () => {
    await mkdir(join(dir, "src"));
    await writeFile(join(dir, "src/a.ts"), "x");
    await writeFile(join(outside, "secret"), "x");
    await symlink(outside, join(dir, "link"));
    await symlink(join(dir, "src/a.ts"), join(dir, "inner-link"));
    expect(await missingContextPaths(dir, ["src/a.ts", "src", "inner-link", "nope.md", "link/secret", "src/missing.ts"])).toEqual([
      "nope.md",
      "link/secret",
      "src/missing.ts",
    ]);
    expect(await missingContextPaths(dir, [])).toEqual([]);
  });
});

describe("labelPreviousRunPlans", () => {
  it("relabels factory run sections, drops end markers and keeps other text and fenced blocks", () => {
    const plan = mergeRunPlan("Human plan\n\n```\n## Run 9 verification plan\n```", 4, "run four plan");
    const labelled = labelPreviousRunPlans(plan);
    expect(labelled).toContain("Human plan");
    expect(labelled).toContain("## Previous run 4: plan written by an earlier factory run");
    expect(labelled).toContain("run four plan");
    expect(labelled).not.toContain("factory:end");
    expect(labelled).toContain("```\n## Run 9 verification plan\n```");
  });
});

describe("buildPlanPrompt", () => {
  const task = {
    id: "TASK-1",
    title: "Do it",
    description: "Make the thing",
    acceptanceCriteria: [{ index: 1, text: "It works" }],
    definitionOfDone: [{ index: 1, text: "Docs" }],
    references: ["docs/x.md"],
    implementationPlan: null as string | null,
  };

  it("carries the task and asks for the verdict on the existing plan", () => {
    const prompt = buildPlanPrompt(task as never);
    expect(prompt).toContain("Plan TASK-1: Do it");
    expect(prompt).toContain("Make the thing");
    expect(prompt).toContain("1. It works");
    expect(prompt).toContain("1. Docs");
    expect(prompt).toContain("- docs/x.md");
    expect(prompt).toContain("ask_operator");
    expect(prompt).toContain("existingPlan");
    expect(prompt).toContain("The task has no implementation plan yet");
  });

  it("shows the existing plan with earlier factory runs labelled", () => {
    const plan = mergeRunPlan("Human notes", 2, "earlier plan");
    const prompt = buildPlanPrompt({ ...task, implementationPlan: plan } as never);
    expect(prompt).toContain("## Existing implementation plan");
    expect(prompt).toContain("Human notes");
    expect(prompt).toContain("## Previous run 2: plan written by an earlier factory run");
    expect(prompt).not.toContain("## Run 2 verification plan");
    expect(prompt).toContain("Judge whether this plan is enough for this run");
  });
});

describe("verification plan content asked of the plan step", () => {
  const task = {
    id: "TASK-1",
    title: "Do it",
    description: "d",
    acceptanceCriteria: [{ index: 1, text: "It works" }],
    definitionOfDone: [{ index: 1, text: "Docs" }],
    references: [],
    implementationPlan: null as string | null,
  };

  const expectAsksForScenariosAndMethods = (text: string) => {
    expect(text).toContain(`### ${VERIFICATION_SCENARIOS_HEADING}`);
    expect(text).toContain("error cases and empty cases");
    expect(text).toContain("numbered steps");
    expect(text).toContain(`### ${VERIFICATION_METHODS_HEADING}`);
    expect(text).toContain("every acceptance criterion and every definition of done item");
    for (const method of VERIFICATION_METHODS) expect(text).toContain(method);
  };

  it("names the three methods in the order observed, test, read", () => {
    expect(VERIFICATION_METHODS).toEqual(["observed", "test", "read"]);
  });

  it("asks for scenarios and a method per requirement in the plan prompt", () => {
    expectAsksForScenariosAndMethods(buildPlanPrompt(task as never));
    expectAsksForScenariosAndMethods(PLAN_OUTPUT_INSTRUCTION);
  });

  it("keeps the request in a revision prompt", () => {
    const revision = { version: 1, comment: "add an empty case", implementationPlan: "i", verificationPlan: "v" };
    expectAsksForScenariosAndMethods(buildPlanPrompt(task as never, undefined, revision));
  });

  it("describes the scenarios and methods in the verificationPlan schema field", () => {
    const description = planOutputSchema.shape.verificationPlan.description ?? "";
    expectAsksForScenariosAndMethods(description);
  });

  it("keeps the scenarios and methods text in the plan the schema returns", () => {
    const verificationPlan = `### ${VERIFICATION_SCENARIOS_HEADING}\n1. Empty list\n### ${VERIFICATION_METHODS_HEADING}\n- AC1: test`;
    const parsed = planOutputSchema.parse({ ...validPlan, verificationPlan });
    expect(parsed.verificationPlan).toBe(verificationPlan);
  });
});

describe("taskPlanDigest", () => {
  const base = {
    title: "Do it",
    description: "why",
    acceptanceCriteria: [{ text: "a" }],
    definitionOfDone: [{ text: "d" }],
    references: ["r"],
    implementationPlan: "plan",
  };

  it("is stable for the same fields and ignores a checked box and surrounding plan whitespace", () => {
    expect(taskPlanDigest({ ...base, acceptanceCriteria: [{ text: "a", checked: true }], implementationPlan: "plan\n" })).toBe(taskPlanDigest(base));
  });

  it.each([
    ["title", { title: "Do more" }],
    ["description", { description: "other" }],
    ["acceptance criteria", { acceptanceCriteria: [{ text: "a" }, { text: "b" }] }],
    ["definition of done", { definitionOfDone: [] }],
    ["references", { references: [] }],
    ["implementation plan", { implementationPlan: "new plan" }],
  ])("changes when the %s changes", (_name, change) => {
    expect(taskPlanDigest({ ...base, ...change })).not.toBe(taskPlanDigest(base));
  });

  it("treats a missing description and plan as empty", () => {
    expect(taskPlanDigest({ ...base, description: null, implementationPlan: undefined })).toBe(
      taskPlanDigest({ ...base, description: "", implementationPlan: "" }),
    );
  });
});
