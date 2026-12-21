import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { labelPreviousRunPlans, mergeRunPlan } from "../backlog/plan.js";
import {
  buildPlanPrompt,
  CONTEXT_REJECTED,
  isEvidenceContextPath,
  isWorktreeRelativePath,
  PLAN_OUTPUT_INSTRUCTION,
  PLAN_PROOF_INSTRUCTION,
  VERIFICATION_METHODS,
  verificationPlanMarkdown,
  checkExpectedMethods,
  missingContextPaths,
  planOutputSchema,
  planStepOutputSchema,
  PLAN_CRITERIA_INSTRUCTION,
  PLAN_NO_CRITERIA_INSTRUCTION,
  CRITERION_REJECTED,
  resolveCriteriaChanges,
  splitContextEntries,
  taskPlanDigest,
} from "./plan.js";

const validPlan = {
  specSummary: "No open decisions.",
  implementationPlan: "1. change it",
  verificationPlan: "### AC1\nwill test",
  scenarios: [
    { name: "Empty list", spec: "the page shows the empty message", steps: ["open the page", "see the empty message"] },
    { name: "Full list", spec: "the page shows every item", steps: ["add two items"] },
  ],
  expectedMethods: [
    { kind: "ac", number: 1, method: "observed" },
    { kind: "dod", number: 1, method: "read" },
  ],
  context: [{ path: "src/a.ts", why: "the code" }],
  existingPlan: { verdict: "none", reason: "no plan yet" },
};

describe("planOutputSchema", () => {
  it("accepts a complete plan", () => {
    expect(planOutputSchema.safeParse(validPlan).success).toBe(true);
  });

  it.each(["scenarios"])("rejects a plan without %s", (field) => {
    const { [field]: _removed, ...rest } = validPlan as Record<string, unknown>;
    expect(planOutputSchema.safeParse(rest).success).toBe(false);
  });

  it("rejects a scenario without steps, two scenarios with one name and an unknown method", () => {
    const [first, second] = validPlan.scenarios;
    expect(planOutputSchema.safeParse({ ...validPlan, scenarios: [{ ...first, steps: [] }] }).success).toBe(false);
    expect(planOutputSchema.safeParse({ ...validPlan, scenarios: [first, { ...second, name: first!.name }] }).success).toBe(false);
    expect(planOutputSchema.safeParse({ ...validPlan, scenarios: [] }).success).toBe(true);
    expect(planOutputSchema.safeParse({ ...validPlan, expectedMethods: [{ kind: "ac", number: 1, method: "guess" }] }).success).toBe(false);
    expect(planOutputSchema.safeParse({ ...validPlan, expectedMethods: [{ kind: "ac", number: 0, method: "test" }] }).success).toBe(false);
  });

  it.each(["specSummary", "implementationPlan", "verificationPlan", "context", "existingPlan"])("rejects a plan without %s", (field) => {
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

  it.each(["/etc/passwd", "../outside", "a/../../outside", "..", ".", "", "~/x", "C:\\x", "a\\b", "C:/x"])(
    "accepts a plan whose context list mixes src/a.ts with the path %j",
    (bad) => {
      const context = [{ path: "src/a.ts", why: "x" }, { path: bad, why: "x" }];
      expect(planOutputSchema.safeParse({ ...validPlan, context }).success).toBe(true);
    },
  );

  it.each(["/etc/passwd", "../outside", "a/../../outside", "..", ".", "", "~/x", "C:\\x", "a\\b", "C:/x"])("isWorktreeRelativePath rejects %j", (bad) => {
    expect(isWorktreeRelativePath(bad)).toBe(false);
  });

  it.each(["src/a.ts", "a/../b.ts", "./a.ts", "docs", "~name/x"])("accepts the context path %j", (good) => {
    expect(isWorktreeRelativePath(good)).toBe(true);
  });
});

const FAKE_HOME = "/tmp/h";

describe("isEvidenceContextPath", () => {
  it.each(["/tmp/h/runs/48/evidence/live-review/x.md", "/tmp/h/runs/48/evidence", "/tmp/h/runs/48/evidence/"])("accepts %j", (good) => {
    expect(isEvidenceContextPath(good, FAKE_HOME)).toBe(true);
  });

  it.each([
    "/tmp/h/runs/48/evidence/../../x",
    "/tmp/h/runs/48/state/x",
    "/tmp/h/runs/abc/evidence/x",
    "/tmp/h/runs/48/evidencex/x",
    "/tmp/other/runs/48/evidence/x",
    "/tmp/h/runs/48/work/../evidence/x",
    "runs/48/evidence/x",
    "/tmp/h/runs/48/evidence/a\\b",
    "/tmp/h/runs//evidence/x",
  ])("rejects %j", (bad) => {
    expect(isEvidenceContextPath(bad, FAKE_HOME)).toBe(false);
  });
});

describe("splitContextEntries", () => {
  it("keeps usable entries in order and gives each rejected one its reason", () => {
    const evidence = "/tmp/h/runs/48/evidence/x.md";
    const entries = ["src/a.ts", "/etc/passwd", evidence, "../out", "~/x", "", "src/a.ts", "C:\\x", "a/../../b"].map((p) => ({ path: p, why: "w" }));
    const { valid, rejected } = splitContextEntries(entries, FAKE_HOME);
    expect(valid.map((e) => e.path)).toEqual(["src/a.ts", evidence, "src/a.ts"]);
    expect(rejected).toEqual([
      { path: "/etc/passwd", reason: CONTEXT_REJECTED.absolute },
      { path: "../out", reason: CONTEXT_REJECTED.escapes },
      { path: "~/x", reason: CONTEXT_REJECTED.home },
      { path: "", reason: CONTEXT_REJECTED.empty },
      { path: "C:\\x", reason: CONTEXT_REJECTED.absolute },
      { path: "a/../../b", reason: CONTEXT_REJECTED.escapes },
    ]);
  });

  it("handles an empty list", () => {
    expect(splitContextEntries([], FAKE_HOME)).toEqual({ valid: [], rejected: [] });
  });
});

describe("planStepOutputSchema", () => {
  it("defaults rejectedContext to an empty list for a row stored without it", () => {
    const parsed = planStepOutputSchema.parse({ ...validPlan, missingContext: [] });
    expect(parsed.rejectedContext).toEqual([]);
  });
});

describe("PLAN_OUTPUT_INSTRUCTION", () => {
  it("tells the agent about evidence paths and that other paths are dropped", () => {
    expect(PLAN_OUTPUT_INSTRUCTION).toContain("<factory home>/runs/<run id>/evidence/...");
    expect(PLAN_OUTPUT_INSTRUCTION).toContain("dropped and shown to the operator");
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
    expect(await missingContextPaths(dir, ["src/a.ts", "src", "inner-link", "nope.md", "link/secret", "src/missing.ts"], FAKE_HOME)).toEqual([
      "nope.md",
      "link/secret",
      "src/missing.ts",
    ]);
    expect(await missingContextPaths(dir, [], FAKE_HOME)).toEqual([]);
  });

  it("checks an evidence path against the real evidence folder", async () => {
    const home = join(outside, "home");
    const evidence = join(home, "runs", "48", "evidence");
    await mkdir(join(evidence, "sub"), { recursive: true });
    await writeFile(join(evidence, "sub", "x.md"), "x");
    await writeFile(join(home, "secret"), "x");
    await symlink(join(home, "secret"), join(evidence, "leak"));
    await symlink(evidence, join(dir, "link"));
    const paths = [join(evidence, "sub", "x.md"), join(evidence, "sub", "nope.md"), join(evidence, "leak"), "link/sub/x.md"];
    expect(await missingContextPaths(dir, paths, home)).toEqual([join(evidence, "sub", "nope.md"), join(evidence, "leak"), "link/sub/x.md"]);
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

  it("asks about unstated behavior before implementation and carries prior answers on revision", () => {
    const prompt = buildPlanPrompt(task as never, 2, undefined, {
      version: 1, comment: "Add coverage", specSummary: "Only change the row action.",
      planAnswers: [{ question: "Change bulk too?", reply: "Leave bulk alone." }],
      implementationPlan: "i", verificationPlan: "v",
    });
    expect(prompt).toContain("MUST call ask_operator and stop");
    expect(prompt).toContain("Operator reply: Leave bulk alone.");
    expect(prompt).toContain("Only change the row action.");
  });

  it("carries the task and asks for the verdict on the existing plan", () => {
    const prompt = buildPlanPrompt(task as never, 2);
    expect(prompt).toContain("Plan TASK-1: Do it");
    expect(prompt).toContain("Make the thing");
    expect(prompt).toContain("1. It works");
    expect(prompt).toContain("1. Docs");
    expect(prompt).toContain("- docs/x.md");
    expect(prompt).toContain("ask_operator");
    expect(prompt).toContain("existingPlan");
    expect(prompt).toContain("The task has no implementation plan yet");
  });

  it("points the planner at the repo's verification skills and prefers a check in the running app", () => {
    const prompt = buildPlanPrompt(task as never, 2);
    expect(prompt).toContain(PLAN_PROOF_INSTRUCTION);
    expect(PLAN_PROOF_INSTRUCTION).toContain("SKILL.md under .claude/skills");
    expect(PLAN_PROOF_INSTRUCTION).toContain("Strongly prefer at least one check that exercises the change in the running app");
    expect(PLAN_PROOF_INSTRUCTION).toContain("If you plan no check in the running app, say why");
    expect(prompt.indexOf(PLAN_PROOF_INSTRUCTION)).toBeLessThan(prompt.indexOf("Finish with the structured result"));
  });

  it("states the approved live-check spend and asks for checks without cost conditions", () => {
    const prompt = buildPlanPrompt(task as never, 2);
    expect(prompt).toContain("The operator approves spending up to $2 in each verify session on live checks");
    expect(prompt).toContain("Nobody needs to ask for this spend.");
    expect(prompt).toContain("do not write that a check depends on approval of its cost");
    expect(prompt).toContain("Give the expected cost of each such check");
    expect(prompt).toContain("add up to more than the allowance, say so in the verification plan");
    expect(prompt.indexOf("The operator approves spending")).toBeLessThan(prompt.indexOf("Finish with the structured result"));
  });

  it("shows the existing plan with earlier factory runs labelled", () => {
    const plan = mergeRunPlan("Human notes", 2, "earlier plan");
    const prompt = buildPlanPrompt({ ...task, implementationPlan: plan } as never, 2);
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
    expect(text).toContain("`scenarios`");
    expect(text).toContain("error cases and empty cases");
    expect(text).toContain("`steps`");
    expect(text).toContain("`expectedMethods`");
    expect(text).toContain("every acceptance criterion and every definition of done item");
    for (const method of VERIFICATION_METHODS) expect(text).toContain(method);
  };

  it("names the three methods in the order observed, test, read", () => {
    expect(VERIFICATION_METHODS).toEqual(["observed", "test", "read"]);
  });

  it("asks for the scenarios and methods as lists in the plan prompt", () => {
    expectAsksForScenariosAndMethods(buildPlanPrompt(task as never, 2));
    expectAsksForScenariosAndMethods(PLAN_OUTPUT_INSTRUCTION);
  });

  it("keeps the request in a revision prompt", () => {
    const revision = { version: 1, comment: "add an empty case", implementationPlan: "i", verificationPlan: "v" };
    expectAsksForScenariosAndMethods(buildPlanPrompt(task as never, 2, undefined, revision));
  });

  it("describes the lists in the verificationPlan schema field", () => {
    expectAsksForScenariosAndMethods(planOutputSchema.shape.verificationPlan.description ?? "");
  });

  it("parses a plan stored before the lists existed with empty lists", () => {
    const stored = { implementationPlan: "i", verificationPlan: "### Scenarios\n1. old", context: [], existingPlan: { verdict: "none", reason: "r" }, missingContext: [] };
    const parsed = planStepOutputSchema.parse(stored);
    expect(parsed.scenarios).toEqual([]);
    expect(parsed.expectedMethods).toEqual([]);
  });

  it("renders the lists after the markdown and leaves an old plan unchanged", () => {
    const text = verificationPlanMarkdown(planOutputSchema.parse(validPlan));
    expect(text).toBe(
      [
        "### AC1\nwill test",
        "### Scenarios",
        "1. Empty list\n   - One-line spec: the page shows the empty message\n   - Steps:\n     1. open the page\n     2. see the empty message\n2. Full list\n   - One-line spec: the page shows every item\n   - Steps:\n     1. add two items",
        "### Expected methods",
        "- AC 1: observed\n- DoD 1: read",
      ].join("\n\n"),
    );
    expect(verificationPlanMarkdown({ verificationPlan: "### Scenarios\n1. old\n" })).toBe("### Scenarios\n1. old");
    expect(verificationPlanMarkdown({ verificationPlan: "v", scenarios: [], expectedMethods: [] })).toBe("v");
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

describe("criteriaChanges", () => {
  const current = [
    { kind: "ac" as const, number: 1, text: "vague" },
    { kind: "ac" as const, number: 2, text: "good" },
  ];
  const empty = { remove: [], amend: [], add: [] };

  it("is optional in the plan output and defaults every list", () => {
    expect(planOutputSchema.safeParse(validPlan).success).toBe(true);
    const parsed = planOutputSchema.parse({ ...validPlan, criteriaChanges: { add: ["new one"] } });
    expect(parsed.criteriaChanges).toEqual({ remove: [], amend: [], add: ["new one"] });
  });

  it("rejects a removal without text, a number below 1, an amendment without new text and an empty addition", () => {
    for (const criteriaChanges of [{ remove: [{ number: 1 }] }, { remove: [{ number: 0, text: "x" }] }, { amend: [{ number: 1, text: "x" }] }, { add: [""] }]) {
      expect(planOutputSchema.safeParse({ ...validPlan, criteriaChanges }).success).toBe(false);
    }
  });

  it("is kept by the stored form, with the rejected changes", () => {
    const criteriaChanges = { remove: [{ number: 1, text: "vague" }], amend: [{ number: 2, text: "good", newText: "better" }], add: ["precise"] };
    const criteriaRejected = [{ number: 5, text: "x", reason: CRITERION_REJECTED.outOfRange }];
    const parsed = planStepOutputSchema.parse({ ...validPlan, missingContext: [], criteriaChanges, criteriaRejected });
    expect(parsed.criteriaChanges).toEqual(criteriaChanges);
    expect(parsed.criteriaRejected).toEqual(criteriaRejected);
    expect(planStepOutputSchema.parse({ ...validPlan, missingContext: [] }).criteriaRejected).toEqual([]);
  });

  it("keeps a removal, an amendment and an addition that match the task", () => {
    const changes = { remove: [{ number: 1, text: " vague " }], amend: [{ number: 2, text: "good", newText: " better " }], add: ["precise", "precise", "better", ""] };
    expect(resolveCriteriaChanges(changes, current)).toEqual({
      remove: [{ number: 1, text: "vague" }],
      amend: [{ number: 2, text: "good", newText: "better" }],
      add: ["precise"],
      rejected: [],
    });
  });

  it("rejects a removal or amendment with a number out of range, text that differs or a number already used", () => {
    const result = resolveCriteriaChanges(
      { remove: [{ number: 5, text: "x" }, { number: 2, text: "other" }, { number: 1, text: "vague" }], amend: [{ number: 1, text: "vague", newText: "y" }], add: [] },
      current,
    );
    expect(result.remove).toEqual([{ number: 1, text: "vague" }]);
    expect(result.amend).toEqual([]);
    expect(result.rejected).toEqual([
      { number: 5, text: "x", reason: CRITERION_REJECTED.outOfRange },
      { number: 2, text: "other", reason: CRITERION_REJECTED.textDiffers },
      { number: 1, text: "vague", newText: "y", reason: CRITERION_REJECTED.repeated },
    ]);
  });

  it("allows re-adding the text of a criterion that is being removed, and ignores an amendment that changes nothing", () => {
    const result = resolveCriteriaChanges({ remove: [{ number: 1, text: "vague" }], amend: [{ number: 2, text: "good", newText: "good" }], add: ["vague"] }, current);
    expect(result.add).toEqual(["vague"]);
    expect(result.amend).toEqual([]);
  });

  it("returns nothing for no proposal", () => {
    expect(resolveCriteriaChanges(undefined, current)).toEqual({ ...empty, rejected: [] });
  });

  it("is asked for in the prompt and the output instruction, with the numbering rule", () => {
    const task = { id: "T", title: "t", description: "d", acceptanceCriteria: [], definitionOfDone: [], references: [], implementationPlan: null };
    const prompt = buildPlanPrompt(task as never, 2);
    expect(prompt).toContain(PLAN_CRITERIA_INSTRUCTION);
    expect(PLAN_CRITERIA_INSTRUCTION).toContain("`amend` rewords an existing one in place");
    expect(PLAN_CRITERIA_INSTRUCTION).toContain("only when the operator approves");
    expect(PLAN_CRITERIA_INSTRUCTION).toContain("as they will be after your changes");
    expect(PLAN_OUTPUT_INSTRUCTION).toContain("criteriaChanges");
  });

  it("requires criteria in the prompt only when the task has none", () => {
    const base = { id: "T", title: "t", description: "d", definitionOfDone: [], references: [], implementationPlan: null };
    expect(buildPlanPrompt({ ...base, acceptanceCriteria: [] } as never, 2)).toContain(PLAN_NO_CRITERIA_INSTRUCTION);
    expect(buildPlanPrompt({ ...base, acceptanceCriteria: [{ index: 1, text: "It works" }] } as never, 2)).not.toContain(PLAN_NO_CRITERIA_INSTRUCTION);
    expect(PLAN_NO_CRITERIA_INSTRUCTION).toContain("You must return `criteriaChanges`");
    expect(PLAN_OUTPUT_INSTRUCTION).toContain("required when the task has no acceptance criteria");
  });

  it("shows the previous proposal in a revision and omits the section when there was none", () => {
    const task = { id: "T", title: "t", description: "d", acceptanceCriteria: [], definitionOfDone: [], references: [], implementationPlan: null };
    const base = { version: 1, comment: "again", implementationPlan: "i", verificationPlan: "v" };
    const withProposal = buildPlanPrompt(task as never, 2, undefined, {
      ...base,
      criteriaChanges: { remove: [{ number: 2, text: "old" }], amend: [{ number: 1, text: "a", newText: "b" }], add: ["new"] },
    });
    expect(withProposal).toContain("### Proposed acceptance criteria changes\n- remove 2. old\n- amend 1. a -> b\n- add: new");
    expect(buildPlanPrompt(task as never, 2, undefined, base)).not.toContain("### Proposed acceptance criteria changes");
  });
});

describe("checkExpectedMethods", () => {
  it("drops out-of-range and repeated items, keeps the first, and lists items with no method", () => {
    const result = checkExpectedMethods(
      [
        { kind: "ac", number: 1, method: "observed" },
        { kind: "ac", number: 1, method: "read" },
        { kind: "ac", number: 4, method: "test" },
        { kind: "dod", number: 1, method: "read" },
      ],
      { ac: 3, dod: 2 },
    );
    expect(result.kept).toEqual([{ kind: "ac", number: 1, method: "observed" }, { kind: "dod", number: 1, method: "read" }]);
    expect(result.dropped.map((d) => d.reason)).toEqual(["the item already has a method", "no such item"]);
    expect(result.missing).toEqual(["AC 2", "AC 3", "DoD 2"]);
  });
});
