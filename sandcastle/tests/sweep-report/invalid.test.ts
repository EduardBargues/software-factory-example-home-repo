import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { HOME, SWEPT, aSweptBranch, excuse, rationale, report, tautology } from "./dsl.ts";

async function errorsOf(t: TestContext, written: object | string): Promise<readonly string[]> {
  const rendering = await aSweptBranch(t).render(written);
  if (rendering.result !== "invalid") assert.fail(JSON.stringify(rendering));
  return rendering.reportErrors;
}

test("an answer that isn't only the report is invalid", async (t) => {
  for (const answer of [
    "",
    `I committed the sweep.\n${JSON.stringify(report())}`,
    `\`\`\`json\n${JSON.stringify(report())}\n\`\`\``,
  ]) {
    const errors = await errorsOf(t, answer);
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? "", /^the agent output is not valid JSON/);
  }
});

test("every missing or malformed field is named", async (t) => {
  const { category: _, ...uncategorised } = tautology;
  const { destination: __, ...unmoved } = rationale;
  const { issue: ___, ...unfiled } = excuse;
  const comments = [uncategorised, { ...tautology, category: "Hack" }, unmoved, unfiled];
  const errors = await errorsOf(t, report({ summary: " ", comments }));
  assert.deepEqual(
    errors.map((error) => error.split(": ")[0]),
    [
      "summary",
      "comments[0].category",
      "comments[1].category",
      "comments[2].destination",
      "comments[3].issue",
    ],
  );
});

test("a value outside what the schema allows is named", async (t) => {
  const merge_danger = { door: "maybe", blast_radius: "none", note: "x".repeat(301) };
  const comments = [
    { ...tautology, location: SWEPT },
    { ...rationale, location: `${SWEPT}:3-4 and 6`, comment: " " },
    { ...excuse, issue: { ...excuse.issue, number: 0 } },
  ];
  const lines_shed = { deleted: 4, added: 0, adr_added: 0 };
  const errors = await errorsOf(t, report({ merge_danger, comments, lines_shed }));
  assert.deepEqual(
    errors.map((error) => error.split(": ")[0]),
    [
      "merge_danger.door",
      "merge_danger.note",
      "comments[0].location",
      "comments[1].location",
      "comments[1].comment",
      "comments[2].issue.number",
      "(report)",
    ],
  );
});

test("a comment outside the swept file is invalid", async (t) => {
  const comments = [{ ...tautology, location: `old/${SWEPT}:2` }, rationale, excuse];
  assert.deepEqual(await errorsOf(t, report({ comments })), [
    `comments[0].location: old/${SWEPT}:2 is not in the swept file ${SWEPT}`,
  ]);
});

test("a backwards or overlapping line range is invalid", async (t) => {
  for (const lines of ["2-1", "0"]) {
    const comments = [{ ...tautology, location: `${SWEPT}:${lines}` }, rationale, excuse];
    assert.deepEqual(await errorsOf(t, report({ comments })), [
      "comments[0].location: a line range must start at 1 or later and not end before it starts",
    ]);
  }
  const overlapping = [excuse, rationale, { ...tautology, location: `${SWEPT}:2-3` }];
  assert.deepEqual(await errorsOf(t, report({ comments: overlapping })), [
    "comments[1].location: overlaps comments[2]: every inventory line belongs to exactly one comment",
  ]);
});

test("a report that covers too few or too many lines is invalid", async (t) => {
  assert.deepEqual(await errorsOf(t, report({ comments: [tautology, rationale] })), [
    `comments: cover 3 lines, but the base baseline lists 4 comment lines in ${SWEPT}`,
  ]);
  const comments = [tautology, rationale, { ...excuse, location: `${SWEPT}:6-7` }];
  assert.deepEqual(await errorsOf(t, report({ comments })), [
    `comments: cover 5 lines, but the base baseline lists 4 comment lines in ${SWEPT}`,
  ]);
});

test("a local path or HTML in the agent's own words is invalid", async (t) => {
  const evidence = { before: `failed in ${HOME}/shop`, after: "see ~/shop/log.txt" };
  const merge_danger = { door: "two-way", blast_radius: "none", note: "see <img src=x>" };
  assert.deepEqual(await errorsOf(t, report({ evidence, merge_danger })), [
    "evidence.before: contains a local/absolute path",
    "evidence.after: contains a local/absolute path",
    "merge_danger.note: HTML/tags are not allowed",
  ]);
});

for (const note of [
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
  test(`a tag start outside a code span is invalid: ${note}`, async (t) => {
    const merge_danger = { door: "two-way", blast_radius: "none", note };
    assert.deepEqual(await errorsOf(t, report({ merge_danger })), [
      "merge_danger.note: HTML/tags are not allowed",
    ]);
  });
}

test("every kind of local path is caught, in every field", async (t) => {
  const branch = aSweptBranch(t);
  const paths = ["/Users/ada/x", "/home/ada/x", "/private/x", "/var/folders/x"];
  const more = [".sandcastle/worktrees/x", `at:${branch.checkoutFolder}/x`, `at:${HOME}/x`];
  for (const title of [...paths, ...more]) {
    const comments = [tautology, rationale, { ...excuse, issue: { ...excuse.issue, title } }];
    assert.deepEqual(await branch.render(report({ summary: title, comments })), {
      result: "invalid",
      reportErrors: [
        "summary: contains a local/absolute path",
        "comments[2].issue.title: contains a local/absolute path",
      ],
    });
  }
});

test("one issue described in two ways is invalid", async (t) => {
  const retitled = { ...excuse.issue, title: "Another title" };
  const extended = { ...excuse.issue, action: "extended" };
  for (const issue of [retitled, extended]) {
    const comments = [{ ...excuse, location: `${SWEPT}:2`, issue }, rationale, excuse];
    assert.deepEqual(await errorsOf(t, report({ comments })), [
      "comments[2].issue: describes #150 differently from comments[0]",
    ]);
  }
});

test("a Decision record moved to an ADR the branch doesn't have is invalid", async (t) => {
  const movedTo = (ref: string) => ({ ...rationale, destination: { kind: "adr", ref } });
  const [first, second] = ["docs/adr/0002-missing.md", "docs/adr/0003-missing.md"];
  const missing = [movedTo(first), { ...movedTo(second), location: `${SWEPT}:2` }, excuse];
  assert.deepEqual(await errorsOf(t, report({ comments: missing })), [
    `comments[0].destination.ref: the branch has no ADR ${first}`,
    `comments[1].destination.ref: the branch has no ADR ${second}`,
  ]);
  for (const ref of [
    "docs/guide.md",
    "docs/adr/a.md.txt",
    "old/docs/adr/a.md",
    "docs/adr/../guide.md",
  ]) {
    const branch = aSweptBranch(t, {
      before: { "docs/guide.md": "x", "docs/adr/a.md.txt": "x", "old/docs/adr/a.md": "x" },
    });
    assert.deepEqual(await branch.render(report({ comments: [tautology, movedTo(ref), excuse] })), {
      result: "invalid",
      reportErrors: [
        "comments[1].destination.ref: must be an ADR file like docs/adr/0001-one-decision.md",
      ],
    });
  }
});
