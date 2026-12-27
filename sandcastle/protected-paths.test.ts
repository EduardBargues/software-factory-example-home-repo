import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Check,
  PROTECTED_PATHS,
  protectedOf,
  protectedPathsTouched,
  pushRefusal,
} from "./protected-paths.ts";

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

test("protectedOf keeps only the paths under a protected root", () => {
  assert.deepEqual(
    protectedOf([
      ".github/workflows/ci.yml",
      "./.github",
      ".//.github/x.yml",
      "src/../.config/x.toml",
      ".config/",
      "CODING_STANDARDS.md:4-9",
      ".pre-commit-config.yaml",
      ".github-notes.md",
      "docs/.github/x.md",
      "src/app.py",
    ]),
    [
      ".github/workflows/ci.yml",
      "./.github",
      ".//.github/x.yml",
      "src/../.config/x.toml",
      ".config/",
      "CODING_STANDARDS.md:4-9",
      ".pre-commit-config.yaml",
    ],
  );
});

test("the protected roots are the ones the protected-paths check guards", () => {
  const hub = dirname(dirname(fileURLToPath(import.meta.url)));
  const script = readFileSync(
    join(hub, ".github", "actions", "protected-paths", "check.sh"),
    "utf8",
  );
  const guarded = /-- \\\n\s*(.+?) \| sort/.exec(script)?.[1]?.split(/\s+/) ?? [];
  assert.deepEqual(guarded, [...PROTECTED_PATHS]);
});

test("the hub's own check runs, and commits that touch nothing pass", () => {
  const hub = dirname(dirname(fileURLToPath(import.meta.url)));
  assert.deepEqual(protectedPathsTouched(hub, hub, "HEAD", "HEAD"), []);
});

const checks =
  (answers: { "protected-paths"?: Check; "brake-settings"?: Check }): Check =>
  (script, ...rest) => {
    const answer = script.includes("/brake-settings/")
      ? answers["brake-settings"]
      : answers["protected-paths"];
    return answer ? answer(script, ...rest) : "";
  };

test("commits that pass both checks can be pushed", () => {
  const scripts: string[] = [];
  const check: Check = (script) => {
    scripts.push(script);
    return "";
  };
  assert.equal(pushRefusal("/hub", "/repo", "b", "h", check), undefined);
  assert.deepEqual(scripts, [
    "/hub/.github/actions/protected-paths/check.sh",
    "/hub/.github/actions/brake-settings/check.sh",
  ]);
});

test("changed brake settings refuse the push and are named", () => {
  const check = checks({ "brake-settings": failing(1, "tool.mypy.strict\n") });
  assert.equal(
    pushRefusal("/hub", "/repo", "b", "h", check),
    "the agent's commits change brake settings in pyproject.toml — refusing to push:\n" +
      "  - tool.mypy.strict\n",
  );
});

test("a push refused by both checks names everything", () => {
  const check = checks({
    "protected-paths": failing(1, ".github/x.yml\n"),
    "brake-settings": failing(1, "tool.mypy.strict\n"),
  });
  assert.equal(
    pushRefusal("/hub", "/repo", "b", "h", check),
    "the agent's commits touch the factory's protected paths — refusing to push:\n" +
      "  - .github/x.yml\n" +
      "the agent's commits change brake settings in pyproject.toml — refusing to push:\n" +
      "  - tool.mypy.strict\n",
  );
});

test("a brake settings check that crashes without naming a setting throws", () => {
  const check = checks({ "brake-settings": failing(1, "") });
  assert.throws(() => pushRefusal("/hub", "/repo", "b", "h", check));
});

test("the hub's own checks run, and commits that change nothing can be pushed", () => {
  const hub = dirname(dirname(fileURLToPath(import.meta.url)));
  assert.equal(pushRefusal(hub, hub, "HEAD", "HEAD"), undefined);
});
