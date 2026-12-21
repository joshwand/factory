// @vitest-environment jsdom
import { expect, it } from "vitest";
import { parseRoute, routePath } from "../lib/route.js";
import { runRoute } from "./TaskParts.js";

it("pins a statement to its run and drops the selection when switching runs", () => {
  const path = "/p/example/t/TASK-1";
  const route = parseRoute(path, "?run=8&statement=s1");
  if (route.page !== "task") throw Error("Expected task");
  expect(routePath(route)).toBe(path + "?run=8&statement=s1");
  expect(routePath(runRoute(route, 9))).toBe(path + "?run=9");
  expect(routePath(parseRoute(path, "?statement=s1"))).toBe(path);
  expect(routePath(parseRoute(path, "?run=8&statement=invalid"))).toBe(path + "?run=8");
});
