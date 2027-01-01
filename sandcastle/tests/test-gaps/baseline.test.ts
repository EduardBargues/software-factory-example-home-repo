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

test("only the file's own answered gaps count out of its score", async (t) => {
  const body = "**Left:** `src/git.py:3` rewords a log";
  const pr = anOpenPr(t, body, AT_BASELINE);
  const grading = gradedWhole([scored(POLL, 9, 11)], [gap("src/git.py", 3), gap(POLL, 42)]);
  const checked = await pr.check(grading);
  assert.equal(checked.result, "blocked");
  assert.deepEqual("lowered" in checked && checked.lowered?.map(({ file }) => file), [POLL]);
});

test("only a reason naming that file, with no line, answers a lowered file", async (t) => {
  const body = "**Left:**\n- `src/git.py` moved\n- `src/poll.py:42` rewords a log";
  const pr = anOpenPr(t, body, AT_BASELINE);
  const checked = await pr.check(gradedWhole([scored(POLL, 8, 10)]));
  assert.equal(checked.result, "blocked");
});

test("the comment counts only the lowered files still without a reason", async (t) => {
  const baseline = baselineOf(scored(POLL, 9, 10), scored("src/git.py", 9, 10));
  const lowered = [scored(POLL, 8, 10), scored("src/git.py", 8, 10)];
  const twice = anOpenPr(t, "", baseline);
  await twice.check(gradedWhole(lowered));
  assert.match(twice.comments[0] ?? "", /no gaps left; 2 files below the mutation baseline\*\*/);
  assert.match(twice.comments[0] ?? "", /Raise each file back with a test/);
  const once = anOpenPr(t, "**Left:** `src/git.py` moved to e2e", baseline);
  await once.check(gradedWhole(lowered));
  assert.match(once.comments[0] ?? "", /no gaps left; 1 file below the mutation baseline\*\*/);
  const none = anOpenPr(t, "**Left:**\n- `src/git.py` moved\n- `src/poll.py` moved", baseline);
  await none.check(gradedWhole(lowered));
  assert.match(none.comments[0] ?? "", /\*\*Tests graded: no gaps left\*\*/);
  assert.doesNotMatch(none.comments[0] ?? "", /Raise each file back/);
});

test("a baseline that can't be read fails no PR", async (t) => {
  const pr = anOpenPr(t, "", "not json");
  assert.deepEqual(await pr.check(gradedWhole([scored(POLL, 0, 10)])), NO_GAPS);
});

test("a file whose baseline had no mutants counts as 100%, so a survivor lowers it", async (t) => {
  const pr = anOpenPr(t, "", baselineOf(scored(POLL, 0, 0)));
  const checked = await pr.check(gradedWhole([scored(POLL, 0, 5)]));
  assert.equal(checked.result, "blocked");
  assert.deepEqual(await pr.check(gradedWhole([scored(POLL, 5, 5)])), NO_GAPS);
});

test("a reason for a .ts file answers it", async (t) => {
  const file = "sandcastle/use-cases/poll.ts";
  const pr = anOpenPr(t, `**Left:**\n- \`${file}\` moved to e2e`, baselineOf(scored(file, 9, 10)));
  assert.deepEqual(await pr.check(gradedWhole([scored(file, 8, 10)])), {
    result: "passed",
    because: "all-answered",
  });
});

test("a reason with a line doesn't answer a lowered file", async (t) => {
  const pr = anOpenPr(t, "**Left:** `src/poll.py:1` rewords a log", AT_BASELINE);
  const checked = await pr.check(gradedWhole([scored(POLL, 8, 10)]));
  assert.equal(checked.result, "blocked");
});
