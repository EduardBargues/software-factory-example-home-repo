import assert from "node:assert/strict";
import { test } from "node:test";
import { checkTestGaps } from "../../interface.ts";
import { COMMIT, anOpenPr, gap, gradedWhole, gradedWith, scored } from "./dsl.ts";

const SKIPPED = { result: "passed", because: "skipped" };

const SKIPPED_GRADINGS: [string, object | string | null, RegExp][] = [
  [
    "a skipped grading",
    { result: "skipped", commit: COMMIT, reason: "the tests already fail" },
    /\*\*Grading skipped:\*\* the tests already fail/,
  ],
  ["a grading that left no result", null, /\*\*Grading skipped:\*\* the grading left no result/],
  ["a grading that isn't JSON", "{", /\*\*Grading skipped:\*\* the grading can't be read/],
  [
    "a grading that misses a field",
    { result: "graded", commit: COMMIT },
    /\*\*Grading skipped:\*\* the grading can't be read/,
  ],
  [
    "a grading of another commit",
    { ...gradedWith([gap("src/poll.py", 42)]), commit: "0000000" },
    /\*\*Grading skipped:\*\* it graded another commit/,
  ],
];

for (const [what, grading, saying] of SKIPPED_GRADINGS) {
  test(`${what} doesn't block, and the comment says why`, async (t) => {
    const pr = anOpenPr(t);
    assert.deepEqual(await pr.check(grading), SKIPPED);
    assert.match(pr.comments[0] ?? "", saying);
  });
}

test("no gaps pass", async (t) => {
  const pr = anOpenPr(t);
  assert.deepEqual(await pr.check(gradedWith([])), { result: "passed", because: "no-gaps" });
});

test("a PR that doesn't exist is refused", async (t) => {
  const pr = anOpenPr(t);
  assert.deepEqual(await pr.check(gradedWith([]), 8), {
    result: "refused",
    reason: "pr-not-found",
  });
});

test("the check fails when GitHub can't be read", async (t) => {
  const pr = anOpenPr(t);
  pr.github.outage = { status: 503, message: "Service Unavailable" };
  const checked = await pr.check(gradedWith([]));
  assert.equal(checked.result, "failed");
  assert.match(checked.result === "failed" ? checked.error : "", /503 Service Unavailable/);
});

test("a PR over the grading budget is blocked, and the comment says to split it", async (t) => {
  const pr = anOpenPr(t);
  const reason = "80 Python lines, limit 72: split this PR";
  assert.deepEqual(await pr.check({ result: "too-big", commit: COMMIT, reason }), {
    result: "too-big",
    reason,
  });
  assert.match(pr.comments[0] ?? "", /\*\*Too big to grade:\*\* 80 Python lines, limit 72: split/);
});

const answering = (
  fetch: typeof globalThis.fetch,
  path: RegExp,
  answer: unknown,
): typeof globalThis.fetch =>
  (async (input, init) => {
    if (!path.test(new URL(String(input)).pathname)) return fetch(input, init);
    return Object.defineProperty(Response.json(answer), "url", { value: String(input) });
  }) as typeof globalThis.fetch;

const checkThrough = (fetch: typeof globalThis.fetch, grading: object) =>
  checkTestGaps(
    { repo: "acme/shop", number: 7, commit: COMMIT, grading: JSON.stringify(grading) },
    { github: fetch },
  );

test("a bug that isn't GitHub's isn't reported as a failed check", async (t) => {
  const pr = anOpenPr(t);
  const misread = answering(pr.github.fetch, /\/contents\//, { type: "file", encoding: "base64" });
  await assert.rejects(
    checkThrough(misread, gradedWhole([scored("src/poll.py", 1, 1)])),
    TypeError,
  );
});

test("a bug while commenting isn't swallowed", async (t) => {
  const pr = anOpenPr(t);
  const misread = answering(pr.github.fetch, /\/comments$/, [null]);
  await assert.rejects(checkThrough(misread, gradedWith([])), TypeError);
});
