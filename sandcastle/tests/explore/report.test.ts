import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { exploreJsonSchema } from "../../interface.ts";
import type { ExploreReport } from "../../interface.ts";
import { DRY_RUN, EASY_CALL, explore, reporting } from "./run-dsl.ts";

const HUMAN = { value: "needs-a-human", reason: "a human decides" } as const;
const DUPLICATES = [
  { ticket: "#12", reason: "same double poll" },
  { ticket: "acme/other-repo#7", reason: "same root cause" },
];

async function reportOf(t: TestContext, output: string): Promise<string> {
  const { run, printed } = await explore(t, {
    request: DRY_RUN,
    agentAnswers: () => ({ output, sessionFile: null }),
  });
  assert.equal(run.result, "explored", JSON.stringify(run));
  return printed.join();
}

async function errorsOf(t: TestContext, output: string): Promise<string[]> {
  const { run, printed } = await explore(t, {
    request: DRY_RUN,
    agentAnswers: () => ({ output, sessionFile: null }),
  });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.deepEqual(printed, []);
  assert.match(run.reason, /^invalid report: /);
  return run.reason.replace("invalid report: ", "").split("; ");
}

test("a report that isn't ready lists its gaps, its risks and its PRs", async (t) => {
  const report = await reportOf(
    t,
    reporting({
      size: { prs: 2, note: "read, then write" },
      readiness: { ready: false, gaps: ["no acceptance criteria", "no scope"] },
      risks: ["scope unclear"],
      verdict: HUMAN,
    }),
  );
  for (const section of [
    "\n## Size\n**2 PRs** — read, then write\n\n",
    "\n## Readiness\n**Not ready**\n- no acceptance criteria\n- no scope\n\n",
    "\n## Risks / open questions\n- scope unclear\n\n",
  ]) {
    assert.ok(report.includes(section), report);
  }
  assert.ok(!report.includes("Possible duplicates"));
});

test("likely duplicates come before where the change lands", async (t) => {
  const report = await reportOf(t, reporting({ duplicates: DUPLICATES, verdict: HUMAN }));
  const section = `
## Possible duplicates
- #12 — same double poll
- acme/other-repo#7 — same root cause

## Where
`;
  assert.ok(report.includes(section), report);
});

const BUILT = [
  { path: "src/poll.py:3-9", note: "polls each repo once" },
  { path: "src/repos.py", note: "dedupes the list" },
];
const ALREADY_BUILT = { value: "already-built", reason: "it exists" } as const;

test("an already-built ticket points to where the behaviour lives", async (t) => {
  const report = await reportOf(t, reporting({ built: BUILT, verdict: ALREADY_BUILT }));
  const section = `
## Already built
- \`src/poll.py:3-9\` — polls each repo once
- \`src/repos.py\` — dedupes the list

## Where
`;
  assert.ok(report.includes(section), report);
});

test("the agent's text can't add a heading or mention a person", async (t) => {
  const report = await reportOf(
    t,
    reporting({
      request: "line one\n## Injected heading\nping @someone",
      where: [{ path: "a.py", note: "one\n## two" }],
      blast_radius: { level: "small", note: "one\n## two" },
      door: { type: "two-way", note: "one\n## two" },
      size: { prs: 1, note: "one\n## two" },
      risks: ["needs @team-x"],
      duplicates: [{ ticket: "#12", reason: "one\n## two" }],
      verdict: { value: "needs-a-human", reason: "one\n## two" },
    }),
  );
  assert.doesNotMatch(report, /\n## (?:Injected|two)/);
  assert.ok(report.includes("@\u200bsomeone") && report.includes("@\u200bteam-x"));
});

test("a quoted Slack link passes and shows as text, not markup", async (t) => {
  const report = await reportOf(
    t,
    reporting({
      request: "render <https://example.com|text>, `<https://x.io|y>`, <https://b.io|z>",
    }),
  );
  assert.ok(
    report.includes(
      "## Request\nrender &lt;https://example.com|text&gt;, `<https://x.io|y>`, &lt;https://b.io|z&gt;\n",
    ),
    report,
  );
});

test("a Slack link in an unclosed code span still shows as text", async (t) => {
  const report = await reportOf(t, reporting({ request: "see `<https://a.com|b>`` here" }));
  assert.ok(report.includes("see `&lt;https://a.com|b&gt;`` here"), report);
});

test("a Slack link right after a lone < is not read as a tag", async (t) => {
  await reportOf(t, reporting({ request: "a <<https://a.com|b> >" }));
});

test("each place a change lands is its own line", async (t) => {
  const report = await reportOf(
    t,
    reporting({
      where: [
        { path: "a.py", note: "one" },
        { path: "b.py", note: "two" },
      ],
    }),
  );
  assert.ok(report.includes("## Where\n- `a.py` — one\n- `b.py` — two\n\n"), report);
});

test("a text's runs of blanks show as one space, with none at its ends", async (t) => {
  const report = await reportOf(t, reporting({ request: "  two  blanks\there  " }));
  assert.ok(report.includes("## Request\ntwo blanks here\n"), report);
});

for (const path of ["a.py x", "src/.."]) {
  test(`a place that isn't a plain repo path is invalid: ${path}`, async (t) => {
    assert.deepEqual(await errorsOf(t, JSON.stringify(where(path))), [`where[0].path: ${PATH}`]);
  });
}

test("a place can name a single line", async (t) => {
  const report = await reportOf(t, JSON.stringify(where("a.py:10")));
  assert.ok(report.includes("- `a.py:10` — x"), report);
});

test("a Slack link over http or without a label passes", async (t) => {
  await reportOf(t, reporting({ request: "see <http://a.com|t> and <https://b.com>" }));
});

for (const request of ["/home/x", "see /private/x", "see /srv/dev/notes"]) {
  test(`a local path at the start or after a space fails: ${request}`, async (t) => {
    assert.deepEqual(await errorsOf(t, reporting({ request })), [
      "request: contains a local/absolute path",
    ]);
  });
}

test("a local path right after a Slack link still fails", async (t) => {
  assert.deepEqual(
    await errorsOf(t, reporting({ risks: ["<https://a.com|t>/Users/x"], verdict: HUMAN })),
    ["risks[0]: contains a local/absolute path"],
  );
});

for (const tag of ["<b>", '<a href="https://example.com">x</a>', "<https://example.com|x><br>"]) {
  test(`a report with the HTML ${tag} is invalid`, async (t) => {
    assert.deepEqual(await errorsOf(t, reporting({ request: tag })), [
      "request: HTML/tags are not allowed",
    ]);
  });
}

for (const request of ["run `gh pr view <number>` first", "run ``<b>`` or `x`` <b> ``y`"]) {
  test(`a placeholder quoted in a code span passes and shows as code: ${request}`, async (t) => {
    const report = await reportOf(t, reporting({ request }));
    assert.ok(report.includes(`## Request\n${request}\n`), report);
  });
}

for (const request of [
  "``<b>``",
  "`x`` <b> ``y`",
  "\\` `<path>`",
  "``a`<b>`b``",
  "`` x `<b>`",
  "a <`x`b",
  "a <`x`/b",
  "\\\\`<b>`",
  "`<path>\\`",
]) {
  test(`a tag inside a code span passes: ${request}`, async (t) => {
    await reportOf(t, reporting({ request }));
  });
}

for (const tag of [
  "run gh pr view <number",
  "`<path>` then </b",
  "an <!-- x",
  "an <B> tag",
  "`<b>``",
  "``x` <b>",
  "`a``b` <b>",
  '<a title="`">`',
  "\\`<b>`",
  "\\\\`x` <b>",
  "\\` `x` <b>",
  "`` ` `` <b> `",
  "<!DOCTYPE html>",
]) {
  test(`a tag start outside a code span is invalid: ${tag}`, async (t) => {
    assert.deepEqual(await errorsOf(t, reporting({ request: tag })), [
      "request: HTML/tags are not allowed",
    ]);
  });
}

for (const [name, output] of [
  ["empty", ""],
  ["prose", "## Request\nVERDICT: easy-call"],
  ["fenced JSON", `\`\`\`json\n${reporting()}\n\`\`\``],
] as const) {
  test(`an answer that is ${name} is not a report`, async (t) => {
    const [error = "", ...others] = await errorsOf(t, output);
    assert.match(error, /^the agent output is not valid JSON \(/);
    assert.deepEqual(others, []);
  });
}

const { request: _, ...WITHOUT_REQUEST } = EASY_CALL;
const PATH = "must be repo-relative like src/x.py or src/x.py:10-20";
const where = (path: string) => ({ ...EASY_CALL, where: [{ path, note: "x" }] });
const NOT_A_REFERENCE = "must be an issue reference like #12 or owner/repo#12";
const duplicateOf = (ticket: string) => ({
  ...EASY_CALL,
  duplicates: [{ ticket, reason: "x" }],
  verdict: HUMAN,
});

for (const [name, report, errors] of [
  ["leaves a field out", WITHOUT_REQUEST, [/^request: /]],
  ["adds a field", { ...EASY_CALL, extra: 1 }, [/^\(report\): .*extra/]],
  ["adds a field inside another", { ...EASY_CALL, door: { ...EASY_CALL.door, x: 1 } }, [/^door: /]],
  ["has a blank text", { ...EASY_CALL, request: "  " }, [/^request: required non-empty string$/]],
  ["has a long request", { ...EASY_CALL, request: "x".repeat(501) }, [/^request: /]],
  ["names an unknown door", { ...EASY_CALL, door: { type: "x", note: "x" } }, [/^door\.type: /]],
  [
    "names an unknown verdict",
    { ...EASY_CALL, verdict: { value: "maybe", reason: "x" } },
    [/^verdict\.value: /],
  ],
  ["needs half a PR", { ...EASY_CALL, size: { prs: 1.5, note: "x" } }, [/^size\.prs: /]],
  ["needs no PR", { ...EASY_CALL, size: { prs: 0, note: "x" } }, [/^size\.prs: /]],
  ["says where nothing lands", { ...EASY_CALL, where: [] }, [/^where: /]],
  [
    "lists too much",
    {
      ...EASY_CALL,
      where: Array(11).fill(EASY_CALL.where[0]),
      readiness: { ready: false, gaps: Array(6).fill("x") },
      risks: Array(6).fill("x"),
      duplicates: Array(6).fill(DUPLICATES[0]),
      built: Array(6).fill(BUILT[0]),
      verdict: HUMAN,
    },
    [/^where: /, /^readiness\.gaps: /, /^risks: /, /^duplicates: /, /^built: /],
  ],
  ["names an absolute path", where("/srv/a.py"), [`where[0].path: ${PATH}`]],
  ["names a path outside the repo", where("../a.py"), [`where[0].path: ${PATH}`]],
  [
    "links a duplicate",
    duplicateOf("https://example.com/12"),
    [`duplicates[0].ticket: ${NOT_A_REFERENCE}`],
  ],
  [
    "names a duplicate without its #",
    duplicateOf("12"),
    [`duplicates[0].ticket: ${NOT_A_REFERENCE}`],
  ],
  [
    "names a duplicate and more",
    duplicateOf("#12 and #13"),
    [`duplicates[0].ticket: ${NOT_A_REFERENCE}`],
  ],
  [
    "isn't ready but names no gap",
    { ...EASY_CALL, readiness: { ready: false, gaps: [] }, verdict: HUMAN },
    ["readiness.gaps: a not-ready ticket must name at least one gap"],
  ],
  [
    "points to built behaviour outside the repo",
    { ...EASY_CALL, built: [{ path: "../a.py", note: "x" }], verdict: ALREADY_BUILT },
    [`built[0].path: ${PATH}`],
  ],
  [
    "calls a ticket already built but points nowhere",
    { ...EASY_CALL, verdict: ALREADY_BUILT },
    ["built: an already-built ticket must point to where the behaviour lives"],
  ],
  [
    "points to built behaviour with another verdict",
    { ...EASY_CALL, built: BUILT },
    ["verdict.value: a ticket pointing to built behaviour is already-built"],
  ],
  [
    "calls a duplicate easy",
    { ...EASY_CALL, duplicates: DUPLICATES },
    ["verdict.value: a ticket with duplicates goes to needs-a-human"],
  ],
  [
    "calls a duplicate blocked",
    { ...EASY_CALL, duplicates: DUPLICATES, verdict: { value: "blocked", reason: "x" } },
    ["verdict.value: a ticket with duplicates goes to needs-a-human"],
  ],
] as const) {
  test(`a report that ${name} is invalid`, async (t) => {
    const found = await errorsOf(t, JSON.stringify(report));
    assert.equal(found.length, errors.length, found.join("\n"));
    for (const [index, error] of errors.entries()) {
      if (typeof error === "string") assert.equal(found[index], error);
      else assert.match(found[index] ?? "", error);
    }
  });
}

test("a report at every limit is valid", async (t) => {
  const note = "x".repeat(300);
  const full: ExploreReport = {
    request: "x".repeat(500),
    where: Array(10).fill({ path: "src/a.py", note }),
    blast_radius: { level: "large", note },
    door: { type: "one-way", note },
    size: { prs: 5, note },
    readiness: { ready: false, gaps: Array(5).fill(note) },
    risks: Array(5).fill(note),
    duplicates: Array(5).fill({ ticket: "#12", reason: note }),
    built: [],
    verdict: { value: "needs-a-human", reason: note },
  };
  await reportOf(t, JSON.stringify(full));
  await reportOf(t, reporting({ blast_radius: { level: "medium", note } }));
});

test("a ticket that needs ten PRs is valid", async (t) => {
  const report = await reportOf(t, reporting({ size: { prs: 10, note: "ten PRs" } }));
  assert.ok(report.includes("\n## Size\n**10 PRs** — ten PRs\n\n"), report);
});

test("the schema tells Claude the shape, the limits and what each field means", () => {
  const schema = JSON.parse(exploreJsonSchema);
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.properties.where.maxItems, 10);
  assert.deepEqual(schema.properties.verdict.properties.value.enum, [
    "easy-call",
    "needs-a-human",
    "blocked",
    "already-built",
  ]);
  assert.match(schema.properties.size.properties.note.description, /ONE user-facing verb/);
  assert.match(schema.properties.door.properties.note.description, /approved/);
});

test("the schema is draft-07 and describes every field but the listed items and the level and door type", () => {
  const schema = JSON.parse(exploreJsonSchema);
  const undescribed: string[] = [];
  type Node = { description?: string; properties?: Record<string, Node>; items?: Node };
  const walk = (node: Node, path: string): void => {
    const { description, properties = {}, items } = node;
    if (description === undefined) undescribed.push(path);
    else assert.match(description, /^\S.*\S$/, path);
    for (const [name, field] of Object.entries(properties)) walk(field, `${path}.${name}`);
    if (items) walk(items, `${path}[]`);
  };
  walk(schema, "");
  assert.equal(schema.$schema, "http://json-schema.org/draft-07/schema#");
  assert.deepEqual(undescribed, [
    ".where[]",
    ".blast_radius.level",
    ".door.type",
    ".duplicates[]",
    ".built[]",
  ]);
});

test("the schema carries the verdict rules, so that Claude corrects them itself", () => {
  const { if: hasBuilt, then: built, else: notBuilt } = JSON.parse(exploreJsonSchema);
  const { if: hasDuplicates, then: duplicated, else: notDuplicated, ...others } = notBuilt;
  const { if: isNotReady, then: notReady, else: isReady } = notDuplicated;
  const { if: hasRisks, then: risky, else: rest } = isReady;
  const verdict = (value: object) => ({ properties: { verdict: { properties: { value } } } });
  const some = (field: string) => ({
    properties: { [field]: { minItems: 1 } },
    required: [field],
  });
  assert.deepEqual(hasBuilt, some("built"));
  assert.deepEqual(built, verdict({ const: "already-built" }));
  assert.deepEqual(others, verdict({ not: { const: "already-built" } }));
  assert.deepEqual(hasDuplicates, some("duplicates"));
  assert.deepEqual(duplicated, verdict({ const: "needs-a-human" }));
  assert.deepEqual(isNotReady, {
    properties: { readiness: { properties: { ready: { const: false } }, required: ["ready"] } },
    required: ["readiness"],
  });
  assert.deepEqual(notReady, verdict({ not: { const: "easy-call" } }));
  assert.deepEqual(hasRisks, some("risks"));
  assert.deepEqual(risky, verdict({ not: { const: "easy-call" } }));
  assert.equal(rest, undefined);
});
