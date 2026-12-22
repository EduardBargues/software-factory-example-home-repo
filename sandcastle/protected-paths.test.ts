import { test } from "node:test";
import assert from "node:assert/strict";
import { type Check, protectedPathsTouched } from "./protected-paths.ts";

const failing =
  (status: number, stdout: string): Check =>
  () => {
    throw Object.assign(new Error("exit"), { status, stdout });
  };

test("a passing check touches nothing", () => {
  const calls: string[][] = [];
  const check: Check = (...args) => {
    calls.push(args);
    return "";
  };
  assert.deepEqual(protectedPathsTouched("/hub", "/repo", "b", "h", check), []);
  assert.deepEqual(calls, [["/hub/.github/actions/protected-paths/check.sh", "b", "h", "/repo"]]);
});

test("a failing check names the protected paths", () => {
  const check = failing(1, ".github/x.yml\nCODING_STANDARDS.md\n");
  assert.deepEqual(protectedPathsTouched("/hub", "/repo", "b", "h", check), [
    ".github/x.yml",
    "CODING_STANDARDS.md",
  ]);
});

test("a check that cannot run throws", () => {
  assert.throws(() => protectedPathsTouched("/hub", "/repo", "b", "h", failing(128, "")));
});
