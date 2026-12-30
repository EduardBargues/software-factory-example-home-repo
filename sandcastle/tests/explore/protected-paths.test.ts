import { test } from "node:test";
import { readFileSync } from "node:fs";
import { given, when, outcome as then } from "./dsl.ts";

const CHECK = new URL("../../../.github/actions/protected-paths/check.sh", import.meta.url);

const guarded = (name: string): string[] =>
  new RegExp(`^${name}=\\(([^)]*)\\)`, "m")
    .exec(readFileSync(CHECK, "utf8"))?.[1]
    ?.trim()
    .split(/\s+/) ?? [];

const PROTECTED = [
  ...guarded("at_root"),
  ...guarded("at_any_depth").map((name) => `src/pkg/${name}`),
  ...guarded("below_root").map((name) => `src/${name}`),
  ".github/workflows/ci.yml:3-9",
  "./.github",
  ".//.github/x.yml",
  ".config/",
];

const CHUNK = 5;

const CHUNKS = Array.from({ length: Math.ceil(PROTECTED.length / CHUNK) }, (_, i) =>
  PROTECTED.slice(i * CHUNK, (i + 1) * CHUNK),
);

const NOT_PROTECTED = [
  "pyproject.toml",
  "src/app.py",
  ".github-notes.md",
  "docs/.github/x.md",
  "src/my-ruff.toml",
];

for (const [i, paths] of CHUNKS.entries()) {
  test(`when the ticket touches paths the protected-paths check guards (part ${i + 1}), each is named and no other`, async (t) => {
    const scenario = given.an_open_ticket_will_be_explored(t);
    given.the_agent_will_call_it_easy_touching(scenario, ...NOT_PROTECTED, ...paths);
    await when.the_ticket_is_explored(scenario);
    then.the_ticket_got_one_comment_with(
      scenario,
      `it touches a protected path (${paths.map((path) => `\`${path}\``).join(", ")}), so implement doesn't start`,
    );
    then.the_ticket_carries_only(scenario, "agent:explore", "sf:local", "verdict:easy-call");
  });
}

test("when the ticket touches no protected path, implement starts on its own", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_call_it_easy_touching(scenario, ...NOT_PROTECTED);
  await when.the_ticket_is_explored(scenario);
  then.the_ticket_got_one_comment_with(scenario, "implement starts on its own");
});
