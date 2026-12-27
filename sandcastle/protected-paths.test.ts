import { type TestContext, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROTECTED_AT_ANY_DEPTH,
  PROTECTED_BELOW_ROOT,
  PROTECTED_AT_ROOT,
  protectedOf,
  pushRefusal,
} from "./protected-paths.ts";

const hubRoot = dirname(dirname(fileURLToPath(import.meta.url)));

for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) delete process.env[name];
}

function agentCommits(t: TestContext, files: Record<string, string>) {
  const repoRoot = mkdtempSync(join(tmpdir(), "push-refusal-"));
  t.after(() => rmSync(repoRoot, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repoRoot });
  const commit = (changed: Record<string, string>) => {
    for (const [name, text] of Object.entries(changed)) {
      mkdirSync(dirname(join(repoRoot, name)), { recursive: true });
      writeFileSync(join(repoRoot, name), text);
    }
    git("add", "--all");
    git("commit", "--quiet", "-m", "change");
  };
  git("init", "--quiet");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.invalid");
  git("config", "core.hooksPath", "/dev/null");
  git("config", "commit.gpgsign", "false");
  commit({ "pyproject.toml": "[tool.mypy]\nstrict = true\n" });
  commit(files);
  return repoRoot;
}

test("commits that touch no brake can be pushed", (t) => {
  assert.equal(
    pushRefusal(agentCommits(t, { "src/app.py": "x = 1\n" }), "HEAD~1", "HEAD"),
    undefined,
  );
});

test("commits that touch protected paths and change brake settings are refused, naming both", (t) => {
  const repoRoot = agentCommits(t, {
    ".github/x.yml": "x\n",
    "pyproject.toml": "[tool.mypy]\nstrict = false\n",
  });
  assert.equal(
    pushRefusal(repoRoot, "HEAD~1", "HEAD"),
    "the agent's commits touch the factory's protected paths — refusing to push:\n" +
      "  - .github/x.yml\n" +
      "the agent's commits change brake settings in pyproject.toml — refusing to push:\n" +
      "  - tool.mypy.strict\n" +
      "  The commit(s) stay on the local branch HEAD only. Nothing was pushed",
  );
});

test("commits that can't be compared throw, saying why", (t) => {
  const repoRoot = agentCommits(t, { "src/app.py": "x = 1\n" });
  assert.throws(
    () => pushRefusal(repoRoot, "gone", "HEAD"),
    /the protected-paths check could not run, so nothing was pushed: [^]*gone/,
  );
});

test("protectedOf keeps only the protected paths", () => {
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
      "mypy.ini",
      "src/mypy.ini",
      "ruff.toml:3",
      "src/pkg/.ruff.toml",
      "src/my-ruff.toml",
      "pyproject.toml",
      "./pyproject.toml",
      "src/pyproject.toml",
      "src/.gitattributes",
    ]),
    [
      ".github/workflows/ci.yml",
      "./.github",
      ".//.github/x.yml",
      "src/../.config/x.toml",
      ".config/",
      "CODING_STANDARDS.md:4-9",
      ".pre-commit-config.yaml",
      "mypy.ini",
      "ruff.toml:3",
      "src/pkg/.ruff.toml",
      "src/pyproject.toml",
      "src/.gitattributes",
    ],
  );
});

test("the protected paths are the ones the protected-paths check guards", () => {
  const script = readFileSync(
    join(hubRoot, ".github", "actions", "protected-paths", "check.sh"),
    "utf8",
  );
  const listed = (name: string) =>
    new RegExp(`^${name}=\\(([^)]*)\\)`, "m").exec(script)?.[1]?.trim().split(/\s+/) ?? [];
  assert.deepEqual(listed("at_root"), [...PROTECTED_AT_ROOT]);
  assert.deepEqual(listed("at_any_depth"), [...PROTECTED_AT_ANY_DEPTH]);
  assert.deepEqual(listed("below_root"), [...PROTECTED_BELOW_ROOT]);
});
