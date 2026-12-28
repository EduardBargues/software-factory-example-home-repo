import assert from "node:assert/strict";
import { test } from "node:test";
import { sweepJsonSchema } from "../../interface.ts";
import {
  AFTER,
  NOT_BUILT,
  SWEPT,
  aSweptBranch,
  bodyOf,
  excuse,
  rationale,
  report,
  tautology,
} from "./dsl.ts";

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
| \`scripts/deploy.sh:3-4\` | \`The database is slow to wake up,\` | Rationale |
| \`scripts/deploy.sh:6\` | \`Wait for the cache, for now.\` | Excuse |

## Rationale moved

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

test("a report that matches its branch becomes the PR body", NOT_BUILT, async (t) => {
  assert.deepEqual(await aSweptBranch(t).render(report()), { result: "rendered", prBody: BODY });
});

test("a sweep without Rationale or Excuses leaves out their sections", NOT_BUILT, async (t) => {
  const comments = [{ ...tautology, location: `${SWEPT}:1-4` }];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments })));
  assert.deepEqual(body.match(/^## .+$/gm), [
    "## Summary",
    "## Evidence",
    "## Merge Danger",
    "## Classification",
    "## Lines shed",
  ]);
});

test("Excuses of the same issue share one line", NOT_BUILT, async (t) => {
  const comments = [{ ...excuse, location: `${SWEPT}:2` }, rationale, excuse];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments })));
  assert.deepEqual(body.match(/^- #150 .+$/gm), [
    '- #150 "Deploy sleeps instead of checking the cache": filed, with locations `scripts/deploy.sh:2`, `scripts/deploy.sh:6`',
  ]);
});

test("a quoted comment shows as code, whatever it holds", NOT_BUILT, async (t) => {
  const quote = "Cached in ~/.factory/<ref>/\n```";
  const comments = [
    { ...tautology, comment: "use `a | b` here" },
    { ...rationale, comment: "Cached in ~/.factory/<ref>/", destination: { kind: "pr", quote } },
    excuse,
  ];
  const body = bodyOf(await aSweptBranch(t).render(report({ comments })));
  assert.ok(body.includes("| `` use `a \\| b` here `` | Tautology |"), body);
  assert.ok(body.includes("| `Cached in ~/.factory/<ref>/` | Rationale |"), body);
  assert.ok(body.includes(`\n\`\`\`\`text\n${quote}\n\`\`\`\`\n`), body);
});

test("a Rationale moved to an ADR names it and counts its lines", NOT_BUILT, async (t) => {
  const ref = "docs/adr/0002-retry-deploys.md";
  const branch = aSweptBranch(t, { after: { [SWEPT]: AFTER, [ref]: "# Retry deploys\n\nWhy.\n" } });
  const comments = [tautology, { ...rationale, destination: { kind: "adr", ref } }, excuse];
  const lines_shed = { deleted: 4, added: 0, adr_added: 3 };
  const body = bodyOf(await branch.render(report({ comments, lines_shed })));
  assert.ok(body.includes(`| \`${SWEPT}:3-4\` | \`${ref}\` |`), body);
  assert.ok(body.endsWith("ADR lines added: 3."), body);
});

test("a swept file may have any name", NOT_BUILT, async (t) => {
  const sweptFile = "app/[id]/my page.sh";
  const comments = [{ ...tautology, location: `${sweptFile}:1-4` }];
  const after = { [sweptFile]: AFTER, "app/i/my page.sh": "echo hi\n" };
  const body = bodyOf(await aSweptBranch(t, { sweptFile, after }).render(report({ comments })));
  assert.ok(body.includes(`| \`${sweptFile}:1-4\` | \`Deploys the app.\` | Tautology |`), body);
});

test("the schema tells the agent every category and what each one needs", () => {
  const { items } = JSON.parse(sweepJsonSchema).properties.comments;
  type Variant = { properties: { category: { const: string } }; required: string[] };
  assert.deepEqual(
    items.oneOf.map(({ properties, required }: Variant) => [properties.category.const, required]),
    [
      ["Excuse", ["category", "location", "comment", "issue"]],
      ["Rationale", ["category", "location", "comment", "destination"]],
      ["Stale comment", ["category", "location", "comment"]],
      ["Tautology", ["category", "location", "comment"]],
    ],
  );
});
