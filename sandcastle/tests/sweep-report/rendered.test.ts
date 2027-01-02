import assert from "node:assert/strict";
import { test } from "node:test";
import { sweepJsonSchema } from "../../interface.ts";
import { AFTER, SWEPT, aSweptBranch, bodyOf, excuse, rationale, report, tautology } from "./dsl.ts";

const BODY = `## Summary

Deletes all 4 comment lines from the deploy script.

\`\`\`diff
-# Deploys the app.
 deploy --retry 3
\`\`\`

## Evidence

- **Before:** check-comments: scripts/deploy.sh: 4 comments, baseline allows 0
  **After:** Every hook passes.

## Merge Danger

**Door:** two-way

**Blast Radius:** none

Only comments are removed.

## Classification

| Old location | Comment | Category |
|---|---|---|
| \`scripts/deploy.sh:2\` | \`Deploys the app.\` | Tautology |
| \`scripts/deploy.sh:3-4\` | \`The database is slow to wake up,\` | Decision record |
| \`scripts/deploy.sh:6\` | \`Wait for the cache, for now.\` | Excuse |

## Decision records moved

| Old location | Destination |
|---|---|
| \`scripts/deploy.sh:3-4\` | this PR |

\`scripts/deploy.sh:3-4\`:

\`\`\`text
The database is slow to wake up,
so the first try often fails.
\`\`\`

## Excuses

- #150 "Deploy sleeps instead of checking the cache": filed, with locations \`scripts/deploy.sh:6\`

## Lines shed

\`scripts/deploy.sh\`: 4 lines shed (4 deleted, 0 added). ADR lines added: 0.`;

test("a report that matches its branch becomes the PR body", async (t) => {
  assert.deepEqual(await aSweptBranch(t).render(report()), { result: "rendered", prBody: BODY });
});

test("a sweep without Decision records or Excuses leaves out their sections", async (t) => {
  const comments = [{ ...tautology, location: `${SWEPT}:1-4` }];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments })));
  assert.deepEqual(body.match(/^## .+$/gm), [
    "## Summary",
    "## Evidence",
    "## Merge Danger",
    "## Classification",
    "## Lines shed",
  ]);
  assert.ok(body.includes("| Tautology |\n\n## Lines shed\n"), body);
});

test("lines the sweep adds count against the lines it sheds", async (t) => {
  const branch = aSweptBranch(t, { after: { [SWEPT]: `${AFTER}echo done\n` } });
  const merge_danger = { door: "one-way", blast_radius: "all", note: "Ask @ada first." };
  const body = bodyOf(await branch.render(report({ merge_danger })));
  assert.ok(body.includes(`\`${SWEPT}\`: 3 lines shed (4 deleted, 1 added).`), body);
  assert.ok(body.includes("**Door:** one-way\n\n**Blast Radius:** all\n\n"), body);
  assert.ok(body.includes("Ask @\u200bada first."), body);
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
    const merge_danger = { door: "two-way", blast_radius: "none", note };
    const rendering = await aSweptBranch(t).render(report({ merge_danger }));
    assert.equal(rendering.result, "rendered", JSON.stringify(rendering));
  });
}

test("a placeholder quoted in a code span passes and can't render as a tag", async (t) => {
  const evidence = { before: "failed on x `", after: "`<b>` passes" };
  const body = bodyOf(await aSweptBranch(t).render(report({ evidence })));
  assert.ok(body.includes("**After:** `<\u200bb>` passes"), body);
});

test("comments that share their line with code can be swept", async (t) => {
  const code = Array.from({ length: 9 }, (_, i) => `echo ${i}\n`).join("");
  const step = "step # was @@ -1 +1 @@\n";
  const branch = aSweptBranch(t, {
    before: { [SWEPT]: code + step.repeat(12) },
    baseline: JSON.stringify({ files: { [SWEPT]: 12 } }),
    after: { [SWEPT]: code + "step\n".repeat(12) },
  });
  const comments = [{ ...tautology, location: `${SWEPT}:10-21` }];
  const body = bodyOf(await branch.render(report({ comments })));
  assert.ok(body.includes(`\`${SWEPT}\`: 0 lines shed (12 deleted, 12 added).`), body);
});

test("Excuses of different issues get a line each", async (t) => {
  const issue = { number: 151, title: "Deploy has no health check", action: "filed" };
  const comments = [{ ...excuse, location: `${SWEPT}:2`, issue }, rationale, excuse];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments })));
  assert.deepEqual(body.match(/^- #.+$/gm), [
    `- #151 "Deploy has no health check": filed, with locations \`${SWEPT}:2\``,
    `- #150 "Deploy sleeps instead of checking the cache": filed, with locations \`${SWEPT}:6\``,
  ]);
});

test("lines count although git treats the file as binary", async (t) => {
  const branch = aSweptBranch(t, { before: { ".gitattributes": "*.sh -diff\n" } });
  assert.equal(bodyOf(await branch.render(report())), BODY);
});

test("a machine without a home folder can still render", async (t) => {
  assert.equal(bodyOf(await aSweptBranch(t).render(report(), { homeFolder: "" })), BODY);
});

test("a Decision record moved to the code or deleted says so", async (t) => {
  const destination = { kind: "code", ref: "retry | wait" };
  const comments = [
    { ...rationale, location: `${SWEPT}:2`, destination },
    { ...rationale, destination: { kind: "deleted" } },
    { ...excuse, issue: { ...excuse.issue, action: "extended" } },
  ];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments })));
  assert.ok(body.includes(`| \`${SWEPT}:2\` | retry \\| wait |`), body);
  assert.ok(body.includes(`| \`${SWEPT}:3-4\` | deleted |\n\n## Excuses\n`), body);
  assert.ok(body.includes("extended, with locations"), body);
});

test("Excuses of the same issue share one line", async (t) => {
  const comments = [{ ...excuse, location: `${SWEPT}:2` }, rationale, excuse];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments })));
  assert.deepEqual(body.match(/^- #150 .+$/gm), [
    '- #150 "Deploy sleeps instead of checking the cache": filed, with locations `scripts/deploy.sh:2`, `scripts/deploy.sh:6`',
  ]);
});

test("a quoted comment shows as code, whatever it holds", async (t) => {
  const sketch = "-# ~/.factory\n\n";
  const quote = "Cached in ~/.factory/<ref>/\n```";
  const comments = [
    { ...tautology, comment: " use  `a | b`\n here" },
    { ...rationale, comment: "Cached in ~/.factory/<ref>/", destination: { kind: "pr", quote } },
    excuse,
  ];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments, sketch })));
  assert.ok(body.includes("```diff\n-# ~/.factory\n```\n"), body);
  assert.ok(body.includes("| `` use `a \\| b` here `` | Tautology |"), body);
  assert.ok(body.includes("| `Cached in ~/.factory/<ref>/` | Decision record |"), body);
  assert.ok(body.includes(`\n\`\`\`\`text\n${quote}\n\`\`\`\`\n`), body);
});

test("a Decision record moved to an ADR names it and counts its lines", async (t) => {
  const ref = "docs/adr/0002-retry-deploys.md";
  const branch = aSweptBranch(t, {
    after: { [SWEPT]: AFTER, [ref]: "# Retry deploys\n\nWhy.\n", "docs/guide.md": "x\n" },
  });
  const comments = [tautology, { ...rationale, destination: { kind: "adr", ref } }, excuse];
  const body = bodyOf(await branch.render(report({ comments })));
  assert.ok(body.includes(`| \`${SWEPT}:3-4\` | \`${ref}\` |`), body);
  assert.ok(body.endsWith("ADR lines added: 3."), body);
});

test("a swept file may have any name", async (t) => {
  const sweptFile = "app/[id]/<my> page.sh";
  const comments = [{ ...tautology, location: `${sweptFile}:1-4` }];
  const after = { [sweptFile]: AFTER, "app/i/<my> page.sh": "echo hi\n" };
  const body = bodyOf(await aSweptBranch(t, { sweptFile, after }).render(report({ comments })));
  assert.ok(body.includes(`| \`${sweptFile}:1-4\` | \`Deploys the app.\` | Tautology |`), body);
  assert.ok(body.includes(`\`${sweptFile}\`: 4 lines shed (4 deleted, 0 added).`), body);
});

test("the schema tells the agent every category and what each one needs", () => {
  const schema = JSON.parse(sweepJsonSchema);
  const { items, description } = schema.properties.comments;
  assert.equal(schema.$schema, "http://json-schema.org/draft-07/schema#");
  assert.equal(schema.additionalProperties, false);
  assert.match(description, /First match wins/);
  type Variant = { properties: { category: { const: string } }; required: string[] };
  assert.deepEqual(
    items.oneOf.map(({ properties, required }: Variant) => [properties.category.const, required]),
    [
      ["Excuse", ["category", "location", "comment", "issue"]],
      ["Decision record", ["category", "location", "comment", "destination"]],
      ["Stale comment", ["category", "location", "comment"]],
      ["Tautology", ["category", "location", "comment"]],
    ],
  );
});
