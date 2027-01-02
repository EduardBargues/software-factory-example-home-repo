import assert from "node:assert/strict";
import { test } from "node:test";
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

test("a baseline GitHub sends without its contents fails the check", async (t) => {
  const pr = anOpenPr(t);
  pr.misanswer("GET", /\/contents\//, { type: "file", encoding: "base64" });
  const checked = await pr.check(gradedWhole([scored("src/poll.py", 1, 1)]));
  assert.equal(checked.result, "failed");
  assert.match(checked.result === "failed" ? checked.error : "", /did not send the contents/);
});

test("an error that isn't GitHub's while commenting isn't swallowed", async (t) => {
  const pr = anOpenPr(t);
  pr.misanswer("GET", /\/comments$/, [null]);
  await assert.rejects(pr.check(gradedWith([])));
});

test("a comment by a deleted account is passed over, and the grading is still posted", async (t) => {
  const pr = anOpenPr(t);
  const ghost = { id: 1, html_url: "https://github.com/acme/shop/pull/7#c1", user: null };
  pr.misanswer("GET", /\/issues\/7\/comments$/, [{ ...ghost, author_association: "NONE" }]);
  assert.deepEqual(await pr.check(gradedWith([])), { result: "passed", because: "no-gaps" });
  assert.equal(pr.comments.length, 1);
});
