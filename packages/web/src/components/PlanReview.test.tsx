// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { run, task } from "../lib/fixtures.js";
import { emptyState } from "../lib/state.js";
import type { PlanDetail, RunResponse } from "../lib/types.js";
import { NeedsYou } from "./NeedsYou.js";
import {
  NOT_AWAITING_PLAN_MESSAGE,
  NO_CONTEXT_MESSAGE,
  PLAN_ABORTED_MESSAGE,
  PLAN_APPROVED_MESSAGE,
  PlanActions,
  PlanView,
  TASK_CHANGED_MESSAGE,
  NO_EXISTING_PLAN_MESSAGE,
  type PostPlanAction,
} from "./PlanReview.js";
import { STOPPING_MESSAGE, SIGN_IN_MESSAGE, UNREACHABLE_MESSAGE, WORKING_LABEL } from "./BlockedActions.js";
import { TaskCard } from "./TaskCard.js";
import { TaskPage } from "./TaskPage.js";

const plan: PlanDetail = {
  implementationPlan: "1. Change <b>a.ts</b>",
  verificationPlan: "### AC1\nI will run the tests",
  context: [
    { path: "src/a.ts", why: "the code" },
    { path: "docs/gone.md", why: "the design" },
  ],
  existingPlan: { verdict: "insufficient", reason: "it names no files" },
  missingContext: ["docs/gone.md"],
  taskChanged: false,
};
const response = { run: { id: 7 }, steps: [], findings: [], decisions: [], questions: [] } as never;

let root: Root | undefined;
let container: HTMLElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
  vi.unstubAllGlobals();
});

function mount(element: ReactElement): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(element));
}

const buttons = (): HTMLButtonElement[] => [...container.querySelectorAll("button")];
const labels = (): (string | null)[] => buttons().map((b) => b.textContent);
const button = (label: string): HTMLButtonElement => buttons().find((b) => b.textContent === label)!;
const click = async (b: HTMLButtonElement): Promise<void> => {
  await act(async () => {
    b.click();
  });
};

describe("PlanView", () => {
  it("leads with the discovered question and answer and collapses the handoff", () => {
    mount(<PlanView plan={{ ...plan, specSummary: "Preserve the draft on both paths.",
      planAnswers: [{ question: "The CLI can cancel too. Discard drafts?", reply: "Keep both." }] }} />);
    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("I will run the tests");
    expect(container.textContent).toContain("Keep both.");
    expect(container.textContent).toContain("Preserve the draft on both paths.");
    expect(container.textContent).not.toContain("Acceptance criteria changes");
  });
  it("shows both plans, the verdict with its reason and the context list with the missing path flagged", () => {
    mount(<PlanView plan={plan} />);
    const text = container.textContent!;
    expect(text).toContain("Change <b>a.ts</b>");
    expect(container.querySelector(".plan-text b")).toBeNull();
    expect(text).toContain("I will run the tests");
    expect(text).toContain("Existing plan judged insufficient");
    expect(text).toContain("it names no files");
    const items = [...container.querySelectorAll(".plan-context li")];
    expect(items.map((li) => li.querySelector("code")!.textContent)).toEqual(["src/a.ts", "docs/gone.md"]);
    expect(items[0]!.querySelector(".chip-missing")).toBeNull();
    expect(items[1]!.querySelector(".chip-missing")!.textContent).toBe("missing");
  });

  const render = (implementationPlan: string, verificationPlan = "v"): void => mount(<PlanView plan={{ ...plan, implementationPlan, verificationPlan }} />);

  it("renders markdown structure inside the plan text", () => {
    render("## Steps\n\n1. one\n   - nested\n2. two with `inline`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ncode block\n```");
    const md = container.querySelector(".plan-markdown")!;
    expect(md.querySelector("h2")!.textContent).toBe("Steps");
    expect(md.querySelectorAll("ol > li")).toHaveLength(2);
    expect(md.querySelector("ol ul li")!.textContent).toBe("nested");
    expect(md.querySelector("table td")!.textContent).toBe("1");
    expect(md.querySelector("pre code")!.textContent).toContain("code block");
    expect(md.querySelector("li code")!.textContent).toBe("inline");
    expect(md.textContent).not.toContain("`");
  });

  it("keeps hostile content inert", () => {
    render('<script>window.__x=1</script>\n\n<img src=x onerror="alert(1)">\n\n<iframe src="https://e.com"></iframe>\n\n[x](javascript:alert(1)) [ok](https://example.com)');
    const md = container.querySelector(".plan-markdown")!;
    expect(md.querySelector("script, img, iframe")).toBeNull();
    expect(md.innerHTML).not.toContain("javascript:");
    expect(md.querySelector("[onerror]")).toBeNull();
    const links = [...md.querySelectorAll("a")];
    expect(links.find((a) => a.textContent === "x")!.hasAttribute("href")).toBe(false);
    expect(links.find((a) => a.textContent === "ok")!.getAttribute("rel")).toBe("noopener noreferrer");
  });

  const scenarios = [
    { name: "Empty list", spec: "the page shows the empty message", steps: ["open the page", "see the message"] },
    { name: "Full list", spec: "every item shows", steps: ["add two items"] },
  ];
  const expectedMethods = [
    { kind: "ac" as const, number: 1, method: "observed" as const },
    { kind: "dod" as const, number: 2, method: "read" as const },
  ];

  it("shows each scenario with its spec and numbered steps, and the expected method of each item", () => {
    mount(<PlanView plan={{ ...plan, scenarios, expectedMethods }} />);
    const headings = [...container.querySelectorAll("h4")].map((h) => h.textContent);
    expect(headings).toContain("Scenarios");
    expect(headings).toContain("Expected methods");
    const items = [...container.querySelectorAll(".plan-scenarios > li")];
    expect(items.map((li) => li.querySelector("strong")!.textContent)).toEqual(["Empty list", "Full list"]);
    expect(items[0]!.textContent).toContain("the page shows the empty message");
    expect([...items[0]!.querySelectorAll("ol > li")].map((li) => li.textContent)).toEqual(["open the page", "see the message"]);
    expect([...container.querySelectorAll(".plan-methods li")].map((li) => li.textContent)).toEqual(["AC 1 observed", "DoD 2 read"]);
  });

  it("shows no Scenarios or Expected methods block for a plan stored without the lists", () => {
    mount(<PlanView plan={plan} />);
    expect(container.textContent).not.toContain("Expected methods");
    expect(container.querySelector(".plan-scenarios, .plan-methods")).toBeNull();
    expect(container.textContent).toContain("I will run the tests");
    mount(<PlanView plan={{ ...plan, scenarios: [], expectedMethods: [] }} />);
    expect(container.querySelector(".plan-scenarios, .plan-methods")).toBeNull();
  });

  it("shows the lists of an earlier version", () => {
    const versions = [
      { version: 1, stepId: 3, madeAt: 1, comment: null, implementationPlan: "old", verificationPlan: "old v", scenarios, expectedMethods },
      { version: 2, stepId: 9, madeAt: 2, comment: "more", implementationPlan: "new", verificationPlan: "new v" },
    ];
    mount(<PlanView plan={{ ...plan, version: 2, versions }} />);
    expect(container.querySelectorAll(".plan-earlier .plan-scenarios > li")).toHaveLength(2);
    expect(container.querySelector(".plan-earlier .plan-methods")!.textContent).toContain("AC 1 observed");
    expect(container.querySelector(".plan-view > .plan-scenarios")).toBeNull();
  });

  it("renders earlier versions as markdown", () => {
    const versions = [
      { version: 1, stepId: 3, madeAt: 1, comment: null, implementationPlan: "- **bold old**", verificationPlan: "old v" },
      { version: 2, stepId: 9, madeAt: 2, comment: null, implementationPlan: "new", verificationPlan: "new v" },
    ];
    mount(<PlanView plan={{ ...plan, version: 2, versions }} />);
    expect(container.querySelector(".plan-earlier .plan-markdown li strong")!.textContent).toBe("bold old");
  });

  it("tells plan versions apart: the version shown, its send-back comment and the earlier versions with theirs", () => {
    const versions = [
      { version: 1, stepId: 3, madeAt: 1, comment: null, implementationPlan: "first implementation", verificationPlan: "first verification" },
      { version: 2, stepId: 9, madeAt: 2, comment: "Cover the CLI too", implementationPlan: "1. Change <b>a.ts</b>", verificationPlan: "I will run the tests" },
    ];
    mount(<PlanView plan={{ ...plan, version: 2, versions }} />);
    expect(container.querySelector(".plan-version")!.textContent).toBe("Version 2 Sent back with: Cover the CLI too");
    const earlier = [...container.querySelectorAll(".plan-earlier")];
    expect(earlier).toHaveLength(1);
    expect(earlier[0]!.querySelector("summary")!.textContent).toBe("Version 1");
    expect(earlier[0]!.textContent).toContain("first implementation");
    expect(container.textContent).toContain("Earlier versions");
  });

  it("lists removed criteria struck through with their number and added ones, as text", () => {
    const criteriaChanges = { remove: [{ number: 2, text: "Works <i>well</i>" }], amend: [{ number: 1, text: "Fast", newText: "Starts in <b>1s</b>" }], add: ["Starts in a second"] };
    mount(<PlanView plan={{ ...plan, criteriaChanges }} />);
    expect(container.textContent).toContain("Acceptance criteria changes");
    expect(container.querySelector(".plan-criteria-removed del")!.textContent).toBe("2. Works <i>well</i>");
    expect(container.querySelector(".plan-criteria-removed i")).toBeNull();
    expect(container.querySelector(".plan-criteria-amended del")!.textContent).toBe("1. Fast");
    expect(container.querySelector(".plan-criteria-amended")!.textContent).toContain("Starts in <b>1s</b>");
    expect(container.querySelector(".plan-criteria-amended b")).toBeNull();
    expect(container.querySelector(".plan-criteria-added")!.textContent).toContain("Starts in a second");
    expect(container.textContent).toContain("Applied to the task when you approve this plan.");
  });

  it("says when the plan proposes no criteria changes", () => {
    mount(<PlanView plan={plan} />);
    expect(container.textContent).toContain("Acceptance criteria changes");
    expect(container.textContent).toContain("The plan proposes no changes to the acceptance criteria.");
    expect(container.querySelector(".plan-criteria")).toBeNull();
  });

  it("lists the proposed changes that were left out, with the reason, even when nothing else is proposed", () => {
    const criteriaRejected = [{ number: 4, text: "Gone", reason: "no criterion has this number" }, { number: 1, text: "Old", newText: "New", reason: "the criterion with this number has different text" }];
    mount(<PlanView plan={{ ...plan, criteriaRejected }} />);
    const items = [...container.querySelectorAll(".plan-criteria-rejected li")].map((li) => li.textContent);
    expect(items[0]).toContain("4. Gone");
    expect(items[0]).toContain("no criterion has this number");
    expect(items[1]).toContain("1. Old -> New");
    expect(container.textContent).toContain("The plan proposes no changes to the acceptance criteria.");
  });

  it("shows the criteria changes of an earlier version", () => {
    const versions = [
      { version: 1, stepId: 3, madeAt: 1, comment: null, implementationPlan: "first", verificationPlan: "first v", criteriaChanges: { remove: [], amend: [], add: ["Earlier idea"] } },
      { version: 2, stepId: 9, madeAt: 2, comment: "again", implementationPlan: "second", verificationPlan: "second v" },
    ];
    mount(<PlanView plan={{ ...plan, version: 2, versions }} />);
    expect(container.querySelector(".plan-earlier")!.textContent).toContain("Earlier idea");
  });

  it("shows no version line for a daemon that predates plan versions", () => {
    mount(<PlanView plan={plan} />);
    expect(container.querySelector(".plan-version")).toBeNull();
    expect(container.querySelector(".plan-earlier")).toBeNull();
  });

  it("says when the task had no plan", () => {
    mount(<PlanView plan={{ ...plan, existingPlan: { verdict: "none", reason: "nothing there" } }} />);
    expect(container.textContent).toContain("No existing plan");
    expect(container.textContent).toContain(NO_EXISTING_PLAN_MESSAGE);
  });

  it("says when the task changed after the plan was made, and only then", () => {
    mount(<PlanView plan={{ ...plan, taskChanged: true }} />);
    expect(container.textContent).toContain(TASK_CHANGED_MESSAGE);
    act(() => root!.render(<PlanView plan={{ ...plan, taskChanged: false }} />));
    expect(container.textContent).not.toContain(TASK_CHANGED_MESSAGE);
    act(() => root!.render(<PlanView plan={{ ...plan, taskChanged: null }} />));
    expect(container.textContent).not.toContain(TASK_CHANGED_MESSAGE);
  });

  it("lists the rejected context paths with their reasons, as text", () => {
    mount(
      <PlanView
        plan={{
          ...plan,
          rejectedContext: [
            { path: "/etc/passwd", reason: "absolute path outside the worktree and the run evidence folders" },
            { path: "<img src=x>", reason: "not a path inside the worktree" },
          ],
        }}
      />,
    );
    const items = [...container.querySelectorAll(".plan-context-rejected li")];
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("/etc/passwd");
    expect(items[0]!.textContent).toContain("rejected");
    expect(items[0]!.textContent).toContain("absolute path outside the worktree");
    expect(items[1]!.querySelector("code")!.textContent).toBe("<img src=x>");
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows rejected paths and the empty-context message when every entry was rejected", () => {
    mount(<PlanView plan={{ ...plan, context: [], missingContext: [], rejectedContext: [{ path: "../out", reason: "leaves the worktree through .." }] }} />);
    expect(container.textContent).toContain(NO_CONTEXT_MESSAGE);
    expect(container.querySelectorAll(".plan-context-rejected li")).toHaveLength(1);
  });

  it("shows no rejected section when there are none, or when the daemon sends no field", () => {
    mount(<PlanView plan={{ ...plan, rejectedContext: [] }} />);
    expect(container.querySelector(".plan-context-rejected")).toBeNull();
    act(() => root!.render(<PlanView plan={plan} />));
    expect(container.querySelector(".plan-context-rejected")).toBeNull();
  });

  it("shows the reason an empty context list gives", () => {
    mount(<PlanView plan={{ ...plan, context: [], missingContext: [], contextEmptyReason: "a one-line change" }} />);
    expect(container.textContent).toContain("a one-line change");
  });
});

describe("PlanActions", () => {
  it("offers Approve specification and Abort for a run awaiting plan approval, and nothing for other states", () => {
    mount(<PlanActions runId={7} state="awaiting-plan" />);
    expect(labels()).toEqual(["Approve specification", "Send back", "Abort"]);
    for (const state of ["awaiting-human", "blocked", "implement", "done"]) {
      act(() => root!.render(<PlanActions runId={7} state={state} />));
      expect(container.innerHTML).toBe("");
    }
  });

  it("Send back opens a comment box and posts {text} to send-back with a plan outcome", async () => {
    const post = vi.fn<PostPlanAction>().mockResolvedValue(response);
    mount(<PlanActions runId={7} state="awaiting-plan" post={post} />);
    await click(button("Send back"));
    const area = container.querySelector("textarea")!;
    expect(button("Send").disabled).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Cover the error path");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Send"));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "send-back", { text: "Cover the error path" });
    expect(container.querySelector("[role=status]")!.textContent).toBe("Sent back. The plan is being revised.");
  });

  it("sends nothing on the first click; Confirm approve specification posts approve-plan and shows the outcome", async () => {
    const post = vi.fn<PostPlanAction>().mockResolvedValue(response);
    const onDone = vi.fn();
    mount(<PlanActions runId={7} state="awaiting-plan" post={post} onDone={onDone} />);
    await click(button("Approve specification"));
    expect(post).not.toHaveBeenCalled();
    expect(labels()).toEqual(["Confirm approve specification", "Cancel", "Send back", "Abort"]);
    await click(button("Cancel"));
    expect(labels()).toEqual(["Approve specification", "Send back", "Abort"]);
    await click(button("Approve specification"));
    await click(button("Confirm approve specification"));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "approve-plan");
    expect(onDone).toHaveBeenCalledWith("approve-plan", response);
    expect(container.querySelector("[role=status]")!.textContent).toBe(PLAN_APPROVED_MESSAGE);
    act(() => root!.render(<PlanActions runId={7} state="claimed" post={post} />));
    expect(container.textContent).toBe(PLAN_APPROVED_MESSAGE);
  });

  it("Abort posts abort and shows the outcome", async () => {
    const post = vi.fn<PostPlanAction>().mockResolvedValue(response);
    mount(<PlanActions runId={7} state="awaiting-plan" post={post} />);
    await click(button("Abort"));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "abort");
    expect(container.textContent).toContain(PLAN_ABORTED_MESSAGE);
  });

  it("disables both buttons while a request is in flight", async () => {
    let finish!: (r: RunResponse) => void;
    const post = vi.fn<PostPlanAction>().mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mount(<PlanActions runId={7} state="awaiting-plan" post={post} />);
    await click(button("Abort"));
    expect(button(WORKING_LABEL).disabled).toBe(true);
    expect(button("Approve specification").disabled).toBe(true);
    await act(async () => finish(response));
  });

  it.each([
    ["approve-plan", new ApiError("x", 409, "not-awaiting-plan"), NOT_AWAITING_PLAN_MESSAGE],
    ["abort", new ApiError("x", 409, "not-blocked"), NOT_AWAITING_PLAN_MESSAGE],
    ["approve-plan", new ApiError("run 7 does not exist", 404, "not-found"), "The run no longer exists."],
    ["abort", new ApiError("x", 503, "stopping"), STOPPING_MESSAGE],
    ["approve-plan", new ApiError("x", 401), SIGN_IN_MESSAGE],
    ["approve-plan", new ApiError("no route"), UNREACHABLE_MESSAGE],
    ["abort", new ApiError("boom", 500, "internal"), "boom"],
  ])("a failed %s shows the message for %j and leaves the buttons usable", async (action, error, message) => {
    const post = vi.fn<PostPlanAction>().mockRejectedValue(error);
    mount(<PlanActions runId={7} state="awaiting-plan" post={post} />);
    if (action === "abort") await click(button("Abort"));
    else {
      await click(button("Approve specification"));
      await click(button("Confirm approve specification"));
    }
    expect(container.querySelector("[role=alert]")!.textContent).toBe(message);
    expect(buttons().every((b) => !b.disabled)).toBe(true);
    expect(container.querySelector("[role=status]")).toBeNull();
  });
});

describe("labels for runs that wait on the human", () => {
  it("TaskCard says Spec Review for awaiting-plan with no merge Approve, and Ready for review for awaiting-human", () => {
    mount(<TaskCard projectSlug="alpha" task={task({ openRun: run({ state: "awaiting-plan" }) })} />);
    expect(container.querySelector(".status-orange .status-label")!.textContent).toBe("Plan ready for you");
    expect(labels()).toEqual([]);
    act(() => root!.render(<TaskCard projectSlug="alpha" task={task({ openRun: run({ state: "awaiting-human" }) })} />));
    expect(container.querySelector(".status-orange .status-label")!.textContent).toBe("Ready for your review");
    expect(labels()).toEqual(["Approve"]);
  });

  it("the Needs you strip uses the same labels", () => {
    const items = [
      { projectSlug: "alpha", task: task({ taskId: "A-1" }), run: run({ state: "awaiting-plan" }) },
      { projectSlug: "alpha", task: task({ taskId: "A-2" }), run: run({ state: "awaiting-human" }) },
      { projectSlug: "alpha", task: task({ taskId: "A-3" }), run: run({ state: "blocked" }) },
    ];
    mount(<NeedsYou items={items} />);
    expect([...container.querySelectorAll(".chip-needs-you")].map((c) => c.textContent)).toEqual(["Spec Review", "Ready for review", "blocked"]);
  });
});

describe("TaskPage for a run awaiting plan approval", () => {
  const parked = run({ id: 1, state: "awaiting-plan" });
  const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  let runBody: RunResponse;
  let posts: string[];

  beforeEach(() => {
    posts = [];
    runBody = { run: parked, steps: [], findings: [], decisions: [], questions: [], plan };
    vi.stubGlobal(
      "fetch",
      vi.fn((path: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posts.push(path);
          return Promise.resolve(json(runBody));
        }
        if (path === "/api/runs/1") return Promise.resolve(json(runBody));
        if (path.endsWith("/tasks/TASK-1")) {
          return Promise.resolve(json({ project: { id: 1, slug: "alpha" }, task: { taskId: "TASK-1", title: "T", status: "Up Next" }, detail: null, detailError: null, hold: null, runs: [parked] }));
        }
        return Promise.resolve(new Response(JSON.stringify({ error: { code: "not-found", message: "no" } }), { status: 404, headers: { "Content-Type": "application/json" } }));
      }),
    );
  });

  async function render(): Promise<void> {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root!.render(<TaskPage route={{ page: "task", project: "alpha", taskId: "TASK-1" }} state={emptyState} now={2_000_000} />));
  }

  it("shows the plan, offers Approve specification and Abort, and never the merge Approve", async () => {
    await render();
    expect(container.textContent).toContain("I will run the tests");
    expect(container.textContent).toContain("it names no files");
    expect(labels()).toContain("Approve specification");
    expect(labels()).toContain("Abort");
    expect(labels()).not.toContain("Approve");
    expect(labels()).not.toContain("Retry");
  });

  it("approves the plan through the approve-plan route after Confirm", async () => {
    await render();
    await click(button("Approve specification"));
    expect(posts).toEqual([]);
    await click(button("Confirm approve specification"));
    expect(posts).toEqual(["/api/runs/1/approve-plan"]);
    expect(container.textContent).toContain(PLAN_APPROVED_MESSAGE);
  });

  it("shows the reply box and no plan actions when the plan step asked a question", async () => {
    const asked = { ...parked, state: "awaiting-human", openQuestion: true };
    runBody = { run: asked, steps: [], findings: [], decisions: [], questions: [{ id: 1, stepId: 1, question: "Which database?", askedAt: 1, reply: null, repliedAt: null, open: true }], plan: null };
    await act(async () => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root!.render(<TaskPage route={{ page: "task", project: "alpha", taskId: "TASK-1" }} state={emptyState} now={2_000_000} />),
    );
    expect(container.textContent).toContain("Which database?");
    expect(container.querySelector("textarea")).not.toBeNull();
    expect(labels()).not.toContain("Approve specification");
  });
});
