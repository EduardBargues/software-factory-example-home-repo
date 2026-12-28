import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import {
  HOME,
  NOT_BUILT,
  SWEPT,
  aSweptBranch,
  excuse,
  rationale,
  report,
  tautology,
} from "./dsl.ts";

async function errorsOf(t: TestContext, written: object | string): Promise<readonly string[]> {
  const rendering = await aSweptBranch(t).render(written);
  if (rendering.result !== "invalid") assert.fail(JSON.stringify(rendering));
  return rendering.reportErrors;
}

test("an answer that isn't only the report is invalid", NOT_BUILT, async (t) => {
  for (const answer of ["", `I committed the sweep.\n${JSON.stringify(report())}`]) {
    const errors = await errorsOf(t, answer);
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? "", /^the agent output is not valid JSON/);
  }
});

test("every missing or malformed field is named", NOT_BUILT, async (t) => {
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

test("a comment outside the swept file is invalid", NOT_BUILT, async (t) => {
  const comments = [{ ...tautology, location: "other.sh:2" }, rationale, excuse];
  assert.deepEqual(await errorsOf(t, report({ comments })), [
    `comments[0].location: other.sh:2 is not in the swept file ${SWEPT}`,
  ]);
});

test("a backwards or overlapping line range is invalid", NOT_BUILT, async (t) => {
  const backwards = [{ ...tautology, location: `${SWEPT}:2-1` }, rationale, excuse];
  assert.deepEqual(await errorsOf(t, report({ comments: backwards })), [
    "comments[0].location: a line range must start at 1 or later and not end before it starts",
  ]);
  const overlapping = [{ ...tautology, location: `${SWEPT}:2-3` }, rationale, excuse];
  assert.deepEqual(await errorsOf(t, report({ comments: overlapping })), [
    "comments[1].location: overlaps comments[0]: every inventory line belongs to exactly one comment",
  ]);
});

test("a report that leaves out a comment is invalid", NOT_BUILT, async (t) => {
  assert.deepEqual(await errorsOf(t, report({ comments: [tautology, rationale] })), [
    `comments: cover 3 lines, but the base baseline lists 4 comment lines in ${SWEPT}`,
  ]);
});

test("line counts that differ from the branch are invalid", NOT_BUILT, async (t) => {
  const lines_shed = { deleted: 5, added: 1, adr_added: 30 };
  assert.deepEqual(await errorsOf(t, report({ lines_shed })), [
    "lines_shed.deleted: reports 5, but the branch shows 4",
    "lines_shed.added: reports 1, but the branch shows 0",
    "lines_shed.adr_added: reports 30, but the branch shows 0",
  ]);
});

test("a local path or HTML in the agent's own words is invalid", NOT_BUILT, async (t) => {
  const evidence = { before: `failed in ${HOME}/shop`, after: "see ~/shop/log.txt" };
  const merge_danger = { door: "two-way", blast_radius: "none", note: "<details>x</details>" };
  assert.deepEqual(await errorsOf(t, report({ evidence, merge_danger })), [
    "evidence.before: contains a local/absolute path",
    "evidence.after: contains a local/absolute path",
    "merge_danger.note: HTML/tags are not allowed",
  ]);
});

test("one issue described in two ways is invalid", NOT_BUILT, async (t) => {
  const retitled = { ...excuse.issue, title: "Another title" };
  const extended = { ...excuse.issue, action: "extended" };
  for (const issue of [retitled, extended]) {
    const comments = [{ ...excuse, location: `${SWEPT}:2`, issue }, rationale, excuse];
    assert.deepEqual(await errorsOf(t, report({ comments })), [
      "comments[2].issue: describes #150 differently from comments[0]",
    ]);
  }
});

test("a Rationale moved to an ADR the branch doesn't have is invalid", NOT_BUILT, async (t) => {
  for (const ref of ["docs/adr/0002-missing.md", SWEPT]) {
    const comments = [tautology, { ...rationale, destination: { kind: "adr", ref } }, excuse];
    assert.deepEqual(await errorsOf(t, report({ comments })), [
      `comments[1].destination.ref: the branch has no ADR ${ref}`,
    ]);
  }
});
