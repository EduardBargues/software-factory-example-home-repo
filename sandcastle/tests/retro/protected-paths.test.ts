import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { given, when, outcome as then } from "./dsl.ts";

const CHECK = new URL("../../../.github/actions/protected-paths/check.sh", import.meta.url);

function guarded(name: string): string[] {
  const listed = new RegExp(`^${name}=\\(([^)]*)\\)`, "m").exec(readFileSync(CHECK, "utf8"))?.[1];
  const names = listed?.trim().split(/\s+/).filter(Boolean) ?? [];
  assert.ok(names.length > 0, `check.sh lists no ${name}`);
  return names;
}

const PROTECTED = [
  ...guarded("at_root"),
  ...guarded("at_any_depth").map((name) => `src/pkg/${name}`),
  ...guarded("below_root").map((name) => `src/${name}`),
  ".github/workflows/ci.yml:3-9",
  "./.github",
  ".//.github/x.yml",
  ".config/",
];

const CHUNK = 4;

const CHUNKS = Array.from({ length: Math.ceil(PROTECTED.length / CHUNK) }, (_, i) =>
  PROTECTED.slice(i * CHUNK, (i + 1) * CHUNK),
);

const NOT_PROTECTED = [
  "pyproject.toml",
  "./pyproject.toml",
  "src/app.py",
  ".github-notes.md",
  "docs/.github/x.md",
  "src/my-ruff.toml",
];

const GUARDED_ONLY_AT_ROOT = guarded("at_root")
  .filter((name) => !guarded("at_any_depth").includes(name))
  .map((name) => `src/${name}`);

const NOT_CHUNKS = Array.from({ length: Math.ceil(GUARDED_ONLY_AT_ROOT.length / 10) }, (_, i) =>
  GUARDED_ONLY_AT_ROOT.slice(i * 10, (i + 1) * 10),
);

for (const [i, paths] of CHUNKS.entries()) {
  test(`when a proposal touches paths the protected-paths check guards (part ${i + 1}), each is named and no other`, async (t) => {
    const scenario = given.a_report_to_file(t, "One catch.");
    given.a_proposal(scenario, { title: "CI runs the lint", paths: [...NOT_PROTECTED, ...paths] });
    await when.the_report_is_filed(scenario);
    then.the_sub_issue_said(
      scenario,
      "CI runs the lint",
      `**For a human.** It touches a protected path (${paths.map((path) => `\`${path}\``).join(", ")}): build it by hand`,
    );
  });
}

test("when a proposal touches no protected path, it is not for a human", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except", paths: NOT_PROTECTED });
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_listed(scenario, [
    "### Worth building",
    '1. acme/shop#101 "Lint bans bare except" — impact medium · effort S',
  ]);
});

for (const [i, paths] of NOT_CHUNKS.entries()) {
  test(`when a proposal touches below the root what the check guards only at the root (part ${i + 1}), it is not for a human`, async (t) => {
    const scenario = given.a_report_to_file(t, "One catch.");
    given.a_proposal(scenario, { title: "Lint bans bare except", paths });
    await when.the_report_is_filed(scenario);
    then.the_retro_ticket_listed(scenario, [
      "### Worth building",
      '1. acme/shop#101 "Lint bans bare except" — impact medium · effort S',
    ]);
  });
}
