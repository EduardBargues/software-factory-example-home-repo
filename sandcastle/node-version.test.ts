import { test } from "node:test";
import assert from "node:assert/strict";
import { MIN_NODE_MAJOR, nodeVersionProblem } from "./node-version.ts";

test("Node 24 and later start the engine", () => {
  assert.equal(nodeVersionProblem("v24.0.0"), undefined);
  assert.equal(nodeVersionProblem("v25.9.0"), undefined);
});

test("Node before 24 is refused with a message naming the required version", () => {
  const problem = nodeVersionProblem("v22.18.0");
  assert.match(problem ?? "", /Node v22\.18\.0 is too old/);
  assert.match(problem ?? "", new RegExp(`Node >= ${MIN_NODE_MAJOR}`));
});

test("an unreadable version is refused rather than trusted", () => {
  assert.notEqual(nodeVersionProblem("garbage"), undefined);
});
