import assert from "node:assert/strict";
import { test } from "node:test";
import { anOpenPr, baselineOf, gap, gradedWhole, scored } from "./dsl.ts";

const POLL = "src/poll.py";
const AT_BASELINE = baselineOf(scored(POLL, 9, 10));
const NO_GAPS = { result: "passed", because: "no-gaps" };

test("a file scored below its baseline blocks the PR and names both scores", async (t) => {
  const pr = anOpenPr(t, "", AT_BASELINE);
  assert.deepEqual(await pr.check(gradedWhole([scored(POLL, 8, 10)])), {
    result: "blocked",
    unanswered: [],
    lowered: [{ file: POLL, baseline: { caught: 9, total: 10 }, score: { caught: 8, total: 10 } }],
  });
  assert.match(
    pr.comments[0] ?? "",
    /Tests graded: no gaps left; 1 file below the mutation baseline/,
  );
  assert.match(
    pr.comments[0] ?? "",
    /- `src\/poll\.py` scores 80% \(8 of 10\), below its baseline 90% \(9 of 10\): add a test or give a reason/,
  );
});

test("a file that keeps or raises its score passes", async (t) => {
  const pr = anOpenPr(t, "", AT_BASELINE);
  assert.deepEqual(await pr.check(gradedWhole([scored(POLL, 18, 20)])), NO_GAPS);
  assert.deepEqual(await pr.check(gradedWhole([scored(POLL, 10, 10)])), NO_GAPS);
});

test("a file without a baseline passes, and so does a repo without one", async (t) => {
  assert.deepEqual(
    await anOpenPr(t, "", AT_BASELINE).check(gradedWhole([scored("src/git.py", 0, 4)])),
    NO_GAPS,
  );
  assert.deepEqual(await anOpenPr(t).check(gradedWhole([scored(POLL, 0, 4)])), NO_GAPS);
});

test("a reason that names the file lets a lowered score pass", async (t) => {
  const pr = anOpenPr(
    t,
    "**Left:**\n- `src/poll.py` the retry test moved to an e2e run",
    AT_BASELINE,
  );
  assert.deepEqual(await pr.check(gradedWhole([scored(POLL, 8, 10)])), {
    result: "passed",
    because: "all-answered",
  });
  assert.match(
    pr.comments[0] ?? "",
    /- `src\/poll\.py` scores 80% \(8 of 10\), below its baseline 90% \(9 of 10\): the retry test moved to an e2e run/,
  );
});

test("an answered gap in a file doesn't count against its score", async (t) => {
  const pr = anOpenPr(t, "**Left:** `src/poll.py:42` rewords a log", AT_BASELINE);
  const grading = gradedWhole([scored(POLL, 9, 11)], [gap(POLL, 42)]);
  assert.deepEqual(await pr.check(grading), { result: "passed", because: "all-answered" });
});

test("a file reason doesn't answer a gap in that file", async (t) => {
  const pr = anOpenPr(t, "**Left:** `src/poll.py` noise", AT_BASELINE);
  const grading = gradedWhole([scored(POLL, 9, 10)], [gap(POLL, 42)]);
  assert.deepEqual(await pr.check(grading), {
    result: "blocked",
    unanswered: [{ file: POLL, line: 42 }],
  });
});

test("touched files too big to grade whole leave the baseline unchecked", async (t) => {
  const pr = anOpenPr(t, "", AT_BASELINE);
  assert.deepEqual(await pr.check(gradedWhole(null)), NO_GAPS);
  assert.match(pr.comments[0] ?? "", /too many mutants to grade whole/);
});

test("the comment gives the score of the touched files", async (t) => {
  const pr = anOpenPr(t, "", AT_BASELINE);
  await pr.check(gradedWhole([scored(POLL, 9, 10), scored("src/git.py", 3, 5)]));
  assert.match(pr.comments[0] ?? "", /Score of touched files: 80% \(12 of 15 mutants caught\)/);
});

test("a file with no mutants neither fails nor scores a number it can't", async (t) => {
  const pr = anOpenPr(t, "", AT_BASELINE);
  assert.deepEqual(await pr.check(gradedWhole([scored(POLL, 0, 0)])), NO_GAPS);
  assert.match(pr.comments[0] ?? "", /Score of touched files: 100% \(0 of 0 mutants caught\)/);
});
