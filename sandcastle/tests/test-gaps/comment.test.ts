import assert from "node:assert/strict";
import { test } from "node:test";
import { COMMIT, anOpenPr, gap, gradedWith } from "./dsl.ts";

const REASON = "**Left:** `src/git.py:15` rewords a log message";

test("the comment leads with the unanswered gaps and ends with the scores", async (t) => {
  const pr = anOpenPr(t, REASON);
  await pr.check(
    gradedWith([gap("src/git.py", 15), gap("src/poll.py", 42, "-retry(3)\n+retry(4)")]),
  );
  assert.deepEqual(pr.comments, [
    `<!-- test-gaps -->
**Tests graded: 2 gaps left, 1 unanswered**

Close each one with a test, or give its reason under \`**Left:**\` in the PR body, as \`path:line\` in backticks and then the reason.

- \`src/poll.py:42\` needs a test or a reason

  \`\`\`\`diff
  -retry(3)
  +retry(4)
  \`\`\`\`

- \`src/git.py:15\` rewords a log message

Score of changed lines: 80% (8 of 10 mutants caught)
Coverage of changed lines: 96%

<sub>Commit abc1234</sub>`,
  ]);
});

test("the comment shows an answered gap with its reason and asks for nothing", async (t) => {
  const pr = anOpenPr(t, "**Left:** `src/git.py:15` — rewords a log: harmless  ");
  await pr.check(gradedWith([gap("src/git.py", 15)], 9));
  assert.deepEqual(pr.comments, [
    `<!-- test-gaps -->
**Tests graded: 1 gap left, all answered**

- \`src/git.py:15\` rewords a log: harmless

Score of changed lines: 90% (9 of 10 mutants caught)
Coverage of changed lines: 96%

<sub>Commit abc1234</sub>`,
  ]);
});

test("a gap no test runs says so", async (t) => {
  const pr = anOpenPr(t);
  await pr.check(gradedWith([{ ...gap("src/poll.py", 42), reached: false }]));
  assert.match(
    pr.comments[0] ?? "",
    /`src\/poll\.py:42` needs a test or a reason \(no test runs it\)/,
  );
});

test("without a measured coverage the comment leaves it out", async (t) => {
  const pr = anOpenPr(t);
  await pr.check(gradedWith([], 8, null));
  assert.match(pr.comments[0] ?? "", /\*\*Tests graded: no gaps left\*\*/);
  assert.doesNotMatch(pr.comments[0] ?? "", /Coverage|Close each one/);
});

test("a second check updates the comment", async (t) => {
  const pr = anOpenPr(t);
  await pr.check(gradedWith([gap("src/poll.py", 42)]));
  await pr.check(gradedWith([]));
  assert.equal(pr.comments.length, 1);
  assert.match(pr.comments[0] ?? "", /no gaps left/);
});

test("the comment is found among many others, and a person's is never rewritten", async (t) => {
  const pr = anOpenPr(t);
  pr.peopleSay.push("<!-- test-gaps --> mine", ...Array.from({ length: 120 }, () => "Nice."));
  await pr.check(gradedWith([gap("src/poll.py", 42)]));
  await pr.check(gradedWith([]));
  assert.equal(pr.comments.length, 1);
  assert.equal(pr.peopleSay[0], "<!-- test-gaps --> mine");
});

test("a comment too long for GitHub leaves the diffs out", async (t) => {
  const pr = anOpenPr(t);
  const long = `-${"a".repeat(40_000)}`;
  await pr.check(gradedWith([gap("src/poll.py", 1, long), gap("src/poll.py", 2, long)]));
  const [comment = ""] = pr.comments;
  assert.ok(comment.length < 1000);
  assert.match(comment, /`src\/poll\.py:2` needs a test or a reason\n\nScore/);
});

test("a comment with too many gaps for GitHub is cut short", async (t) => {
  const pr = anOpenPr(t);
  await pr.check(gradedWith(Array.from({ length: 2000 }, (_, line) => gap("src/poll.py", line))));
  assert.ok((pr.comments[0] ?? "").length <= 65_536);
  assert.match(pr.comments[0] ?? "", /2000 gaps left, 2000 unanswered/);
});

test("the result stands when the comment can't be posted", async (t) => {
  const pr = anOpenPr(t);
  const answer = pr.github.fetch;
  pr.github.fetch = async (input, init) =>
    init?.method === "POST"
      ? Response.json({ message: "Resource not accessible by integration" }, { status: 403 })
      : answer(input, init);
  assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), {
    result: "blocked",
    unanswered: [{ file: "src/poll.py", line: 42 }],
  });
  assert.deepEqual(pr.comments, []);
});

test("nothing to grade passes and says so", async (t) => {
  const pr = anOpenPr(t);
  const grading = { result: "nothing-to-grade", commit: COMMIT, reason: "no changed code" };
  assert.deepEqual(await pr.check(grading), { result: "passed", because: "nothing-to-grade" });
  assert.match(pr.comments[0] ?? "", /\*\*Nothing to grade:\*\* no changed code/);
});
