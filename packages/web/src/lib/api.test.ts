import { describe, expect, it } from "vitest";
import { ApiError, postReply } from "./api.js";

describe("postReply", () => {
  const runResponse = { run: { id: 7 }, steps: [], findings: [], decisions: [], questions: [] };

  it("POSTs the text as JSON with the cookie credentials and returns the run response", async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const data = await postReply(7, "Use main", async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify(runResponse), { status: 200 });
    });
    expect(data).toEqual(runResponse);
    expect(seen?.url).toBe("/api/runs/7/reply");
    expect(seen?.init?.method).toBe("POST");
    expect(seen?.init?.credentials).toBe("same-origin");
    expect((seen?.init?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(seen?.init?.body))).toEqual({ text: "Use main" });
  });

  it("throws an ApiError carrying the server's code, status and message", async () => {
    const body = { error: { code: "no-open-question", message: "No question is open." } };
    const error = await postReply(7, "x", async () => new Response(JSON.stringify(body), { status: 409 })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "no-open-question", status: 409, message: "No question is open." });
  });

  it("throws an ApiError without a code when the error body is not JSON", async () => {
    const error = await postReply(7, "x", async () => new Response("denied", { status: 401 })).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 401, code: undefined });
  });

  it("throws an ApiError with status 0 when the daemon is unreachable", async () => {
    const error = await postReply(7, "x", async () => {
      throw new Error("offline");
    }).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0 });
    expect((error as Error).message).toContain("offline");
  });
});
