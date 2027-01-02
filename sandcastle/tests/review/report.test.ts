import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { reviewJsonSchema } from "../../interface.ts";
import { BRANCH, FIX, HOME, aShopWithAPr, published, report } from "./dsl.ts";

const risk = (note: string) => ({ kind: "risk", path: null, note });

async function reviewed(t: TestContext, answer: string, hasFixes = false) {
  const shop = aShopWithAPr(t);
  if (hasFixes) shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  const { end } = await published(shop, answer);
  return { end, comment: shop.comments.join("\n"), shop };
}

async function errorsIn(t: TestContext, answer: string, hasFixes = false): Promise<string[]> {
  const { end, comment, shop } = await reviewed(t, answer, hasFixes);
  assert.equal(end.outcome, "failure");
  assert.ok(comment.includes("the agent's report is invalid"), comment);
  assert.deepEqual([shop.pushed(), shop.pull.draft, end.posted], [shop.head, true, false]);
  return end.detail.replace("invalid report: ", "").split("; ");
}

test("the agent gets the report's shape, with what each field means", () => {
  const schema = JSON.parse(reviewJsonSchema);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(Object.keys(schema.properties), ["fixed", "left", "spec", "verdict"]);
  assert.deepEqual(Object.keys(schema.properties.verdict.properties), ["reason"]);
  const { minItems, maxItems } = schema.properties.spec.properties.criteria;
  assert.deepEqual([minItems, maxItems], [1, 15]);
  assert.match(schema.properties.verdict.description, /the runner derives it from/);
  assert.match(schema.properties.fixed.description, /checks it against the branch/);
  const { description } = schema.properties.spec.properties.criteria;
  assert.match(description, /for a ticket the PR doesn't finish, only those the plan items/);
});

test("the comment shows what was fixed apart from what was left", async (t) => {
  const { comment } = await reviewed(
    t,
    report({
      fixed: [FIX],
      left: [
        { kind: "judgment", path: "src/poll.py:14", note: "is a set clearer" },
        risk("case still counts"),
      ],
      verdict: { reason: "one extraction" },
    }),
    true,
  );
  assert.ok(
    comment.includes(`## Fixed
- \`src/poll.py:3\` — extracted the dedup into a helper

## Left for a human
- **judgment** \`src/poll.py:14\` — is a set clearer
- **risk** case still counts

## Spec
- ✅ Each repo is polled once — new scenario
`),
    comment,
  );
  assert.ok(comment.includes("\n**Verdict: fixed** — one extraction\n"), comment);
});

for (const kind of ["blocking", "security", "impact"]) {
  test(`a ${kind} finding left unfixed requires changes, even with fixes`, async (t) => {
    const left = [risk("old logs stay"), { kind, path: null, note: "breaks the callers" }];
    const { end, comment } = await reviewed(t, report({ fixed: [FIX], left }), true);
    assert.equal(end.detail, "changes-required");
    assert.ok(comment.includes(`\n- **${kind}** breaks the callers\n`), comment);
  });
}

test("an acceptance criterion that isn't met requires changes", async (t) => {
  const criteria = [
    { criterion: "Repos are read", met: true, evidence: "scenario" },
    { criterion: "Each repo is polled once", met: false, evidence: "no dedup" },
  ];
  const { end, comment } = await reviewed(t, report({ spec: { criteria } }));
  assert.equal(end.detail, "changes-required");
  assert.ok(comment.includes("- ❌ Each repo is polled once — no dedup"), comment);
});

test("a judgment call or a risk doesn't hold the PR", async (t) => {
  const left = [risk("case still counts"), { kind: "judgment", path: null, note: "rename it" }];
  assert.equal((await reviewed(t, report({ left }))).end.detail, "good-as-is");
});

test("text from the agent can't add headings or notify anyone", async (t) => {
  const reason = "line one\n## Injected\nping @someone";
  const { comment } = await reviewed(t, report({ verdict: { reason } }));
  assert.ok(comment.includes("line one ## Injected ping @\u200bsomeone"), comment);
});

for (const [what, answer] of [
  ["prose", "Looks good to me"],
  ["empty", ""],
  ["fenced", "```json\n{}\n```"],
] as const) {
  test(`an answer that is ${what} instead of JSON is refused`, async (t) => {
    const [error = ""] = await errorsIn(t, answer);
    assert.match(error, /^the agent output is not valid JSON \(/);
  });
}

test("JSON that is no report is refused as a whole", async (t) => {
  for (const answer of ["null", "[]", "7"]) {
    const [error = ""] = await errorsIn(t, answer);
    assert.match(error, /^\(report\): /);
  }
});

test("a report that breaks the shape is refused, naming each field", async (t) => {
  const errors = await errorsIn(
    t,
    JSON.stringify({
      fixed: [{ path: "../outside.py", note: "x" }],
      left: [{ kind: "nit", path: "/srv/dev/a.py", note: "x".repeat(301) }],
      spec: { criteria: [] },
      verdict: { reason: "  " },
      extra: 1,
    }),
  );
  const path = "must be repo-relative like src/x.py or src/x.py:10-20";
  for (const start of [
    `fixed[0].path: ${path}`,
    "left[0].kind: ",
    `left[0].path: ${path}`,
    "left[0].note: ",
    "spec.criteria: ",
    "verdict.reason: required non-empty string",
    '(report): Unrecognized key: "extra"',
  ]) {
    assert.ok(
      errors.some((error) => error.startsWith(start)),
      `${start} in ${errors.join("\n")}`,
    );
  }
});

test("a report with too many findings is refused", async (t) => {
  const left = Array.from({ length: 16 }, (_, each) => risk(`risk ${each}`));
  const fixed = Array.from({ length: 11 }, (_, each) => ({ path: "a.py", note: `fix ${each}` }));
  const errors = await errorsIn(t, report({ left, fixed }));
  assert.deepEqual(
    errors.map((error) => error.split(":")[0]),
    ["fixed", "left"],
  );
});

test("a report that leaves out the fixes on the branch is refused", async (t) => {
  assert.deepEqual(await errorsIn(t, report(), true), [
    "fixed: empty, but the agent committed fixes on the branch",
  ]);
});

test("a report that lists fixes nobody committed is refused", async (t) => {
  assert.deepEqual(await errorsIn(t, report({ fixed: [FIX] })), [
    "fixed: lists fixes, but the agent committed nothing",
  ]);
});

test("a finding listed as both fixed and left is refused", async (t) => {
  const other = { ...FIX, note: "renamed it" };
  const left = [
    { kind: "judgment", ...FIX, path: "src/other.py" },
    { kind: "judgment", ...FIX },
  ];
  const [error = "", rest] = await errorsIn(t, report({ fixed: [other, FIX], left }), true);
  assert.deepEqual([error, rest], ["left[1]: repeats fixed[1]", "list a finding once"]);
});

test("a report that would publish a local path or HTML is refused", async (t) => {
  const answer = report({
    left: [risk("see ~/notes"), risk("<details>hidden</details>"), risk(`it is in:${HOME}/x`)],
  });
  assert.deepEqual(await errorsIn(t, answer), [
    "left[0].note: contains a local/absolute path",
    "left[1].note: HTML/tags are not allowed",
    "left[2].note: contains a local/absolute path",
  ]);
});

test("a placeholder quoted in a code span passes in every field and shows as text", async (t) => {
  const { end, comment } = await reviewed(
    t,
    report({
      fixed: [{ path: "src/poll.py:3", note: "took `<number>`" }],
      left: [risk("on `cd <path> now`")],
      spec: { criteria: [{ criterion: "reads `<ref>`", met: true, evidence: "pins ``<sha>``" }] },
      verdict: { reason: "kept `<Name>`" },
    }),
    true,
  );
  assert.equal(end.detail, "fixed");
  for (const line of [
    "`src/poll.py:3` — took `<\u200bnumber>`",
    "- **risk** on `cd <\u200bpath> now`",
    "- ✅ reads `<\u200bref>` — pins ``<\u200bsha>``",
    "**Verdict: fixed** — kept `<\u200bName>`",
  ]) {
    assert.ok(comment.includes(line), comment);
  }
});

test("a tag split across two fields can't render as HTML", async (t) => {
  const evidence = "`<b>`, `</b>`, `<!-- x -->` and `<?x>` y";
  const criteria = [{ criterion: "x `", met: true, evidence }];
  const { comment } = await reviewed(t, report({ spec: { criteria } }));
  const shown = "x ` — `<\u200bb>`, `<\u200b/b>`, `<\u200b!-- x -->` and `<\u200b?x>` y";
  assert.ok(comment.includes(shown), comment);
});

test("a lone less-than sign before a code span passes", async (t) => {
  const { end } = await reviewed(t, report({ left: [risk("a <`x` b")] }));
  assert.equal(end.detail, "good-as-is");
});

test("a tag outside a code span is refused in every field", async (t) => {
  const tag = "a <b> tag";
  const errors = await errorsIn(
    t,
    report({
      fixed: [{ path: "src/poll.py:3", note: tag }],
      spec: { criteria: [{ criterion: tag, met: true, evidence: tag }] },
      verdict: { reason: tag },
    }),
    true,
  );
  const fields = ["fixed[0].note", "spec.criteria[0].criterion", "spec.criteria[0].evidence"];
  assert.deepEqual(
    errors,
    [...fields, "verdict.reason"].map((f) => `${f}: HTML/tags are not allowed`),
  );
});

for (const note of [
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
  test(`a tag inside a code span passes: ${note}`, async (t) => {
    const { end } = await reviewed(t, report({ left: [risk(note)] }));
    assert.equal(end.detail, "good-as-is");
  });
}

for (const note of [
  "run gh pr view <number>",
  "`<path>` then <b>",
  "close it </details>",
  "<!-- hidden -->",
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
  test(`a tag outside a code span is refused: ${note}`, async (t) => {
    assert.deepEqual(await errorsIn(t, report({ left: [risk(note)] })), [
      "left[0].note: HTML/tags are not allowed",
    ]);
  });
}

test("a report that names the checkout's folder is refused", async (t) => {
  const shop = aShopWithAPr(t);
  const { end } = await published(shop, report({ left: [risk(`in:${shop.checkout}/x`)] }));
  assert.equal(end.detail, "invalid report: left[0].note: contains a local/absolute path");
});
