import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROTECTED_AT_ANY_DEPTH,
  PROTECTED_BELOW_ROOT,
  PROTECTED_AT_ROOT,
  protectedOf,
} from "./protected-paths.ts";

const hubRoot = dirname(dirname(fileURLToPath(import.meta.url)));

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
