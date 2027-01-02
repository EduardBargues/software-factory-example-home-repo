import assert from "node:assert/strict";
import { test } from "node:test";
import { anOpenPr, gap, gradedWith } from "./dsl.ts";

const LEFT = "## Evidence\n\n- **Mutation score:** 80%\n  **Left:** ";
const PASSED = { result: "passed", because: "all-answered" };
const blockedBy = (...lines: number[]) => ({
  result: "blocked",
  unanswered: lines.map((line) => ({ file: "src/poll.py", line })),
});

test("a gap without a reason blocks the PR", async (t) => {
  const pr = anOpenPr(t, "## Evidence\n\nAll green.");
  assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), blockedBy(42));
});

test("a reason beside Left answers its gap", async (t) => {
  const pr = anOpenPr(t, `${LEFT}\`src/poll.py:42\` only rewords a log message`);
  assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), PASSED);
});

test("reasons in a list under Left answer their gaps", async (t) => {
  const pr = anOpenPr(
    t,
    `${LEFT}\r\n  - \`src/poll.py:42\`: rewords a log\r\n  * \`src/git.py:3\` same value\r\n`,
  );
  const grading = gradedWith([gap("src/poll.py", 42), gap("src/git.py", 3)]);
  assert.deepEqual(await pr.check(grading), PASSED);
});

test("a reason after a code block and a hidden comment counts", async (t) => {
  const hidden = "<!-- one -->\n```\ncode\n```\n";
  const pr = anOpenPr(t, `${LEFT}\n${hidden}- \`src/poll.py:42\` rewords a log\n${hidden}`);
  assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), PASSED);
});

test("reasons without bullets count, also after a line that mentions a # sign", async (t) => {
  const pr = anOpenPr(
    t,
    `${LEFT}\n\`src/poll.py:41\` see # 12\n\`src/poll.py:42\` rewords a log\n\`src/poll.py:43\` rewords a log`,
  );
  const gaps = [41, 42, 43].map((line) => gap("src/poll.py", line));
  assert.deepEqual(await pr.check(gradedWith(gaps)), PASSED);
});

const REASONS: Record<string, string> = {
  "in a numbered list": "\n  10. `src/poll.py:42` rewords a log",
  "below a line of prose": "\n  All harmless:\n  - `src/poll.py:42` rewords a log",
  "in a ticked list": "\n  + [x] `src/poll.py:42` rewords a log",
  "wrapped onto the next line": "\n  - `src/poll.py:42`:\n    rewords a log",
  "after locations wrapped over two lines":
    "\n  - `src/poll.py:42`,\n    `src/poll.py:50` reword a log",
  "after locations split by semicolons and slashes":
    "`src/poll.py:41`; `src/poll.py:42` / `src/poll.py:50` reword a log",
  "after prose that names the comment tag": "see `<!--`\n  - `src/poll.py:42` rewords a log",
};

for (const [where, reason] of Object.entries(REASONS)) {
  test(`a reason ${where} counts`, async (t) => {
    const pr = anOpenPr(t, LEFT + reason);
    assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), PASSED);
  });
}

test("several locations and a range share one reason", async (t) => {
  const pr = anOpenPr(
    t,
    `${LEFT}\n- \`src/poll.py:15\`, \`src/poll.py:20-31\` and \`src/poll.py:40\` equivalent values`,
  );
  const at = (...lines: number[]) => gradedWith(lines.map((line) => gap("src/poll.py", line)));
  assert.deepEqual(await pr.check(at(15, 20, 31, 40)), PASSED);
  assert.deepEqual(await pr.check(at(15, 19, 32, 41)), blockedBy(19, 32, 41));
});

test("locations share one reason however loosely they are spaced", async (t) => {
  const locations = "`src/poll.py:40` ,`src/poll.py:41`  `src/poll.py:42` and  `src/poll.py:43`";
  const pr = anOpenPr(t, `${LEFT}\n- ${locations} equivalent values`);
  const at = (...lines: number[]) => gradedWith(lines.map((line) => gap("src/poll.py", line)));
  assert.deepEqual(await pr.check(at(40, 41, 42, 43)), PASSED);
});

test("one reason answers both gaps on a line", async (t) => {
  const pr = anOpenPr(t, `${LEFT}\`src/poll.py:42\` only rewords a log message`);
  const grading = gradedWith([gap("src/poll.py", 42), gap("src/poll.py", 42, "-a\n+b")]);
  assert.deepEqual(await pr.check(grading), PASSED);
});

test("two unanswered gaps on a line are named once", async (t) => {
  const pr = anOpenPr(t);
  const grading = gradedWith([gap("src/poll.py", 42), gap("src/poll.py", 42, "-a\n+b")]);
  assert.deepEqual(await pr.check(grading), blockedBy(42));
});

const NOT_REASONS: Record<string, string> = {
  "a location with no text": `${LEFT}\`src/poll.py:42\``,
  "a location followed only by punctuation": `${LEFT}\`src/poll.py:42\`: ...`,
  "a location followed only by another location": `${LEFT}\`src/poll.py:42\` (\`src/git.py\`)`,
  "a location in the bullet after Left's": `${LEFT}none\n- **Manual test:** ran it\n  - \`src/poll.py:42\` retries`,
  "a location below the next bullet after Left's": `${LEFT}none\n- Not tried: Slack\n  - \`src/poll.py:42\` retries`,
  "a location under another bold label": `**Left:** none\n\n**Screenshots**\n\n\`src/poll.py:42\` retries`,
  "a location under an indented heading": `**Left:** none\n\n  ## Danger\n\n\`src/poll.py:42\` retries`,
  "a location after prose that mentions Left":
    "Write it under `**Left:**` here\n\n`src/poll.py:42` retries",
  "the file name without its path": `${LEFT}\`poll.py:42\` rewords a log`,
  "a line the gap moved away from": `${LEFT}\`src/poll.py:41\` rewords a log`,
  "a location before any heading": "`src/poll.py:42` retries once more",
  "a location outside Left": "## Summary\n\n`src/poll.py:42` retries once more",
  "a location under the heading after Left": `${LEFT}none\n\n## Merge Danger\n\n\`src/poll.py:42\` retries`,
  "a location in a code block": `${LEFT}\n\`\`\`\n\`src/poll.py:42\` rewords a log\n\`\`\`\n`,
  "a location in a code block that never ends": `${LEFT}\n~~~\n\n\`src/poll.py:42\` rewords a log\n`,
  "a location in a hidden comment that never ends": `${LEFT}\n<!--\n\n\`src/poll.py:42\` rewords a log\n`,
  "a location in a hidden comment": `${LEFT}\n<!--\n\`src/poll.py:42\` rewords a log\n-->\n`,
};

for (const [what, body] of Object.entries(NOT_REASONS)) {
  test(`${what} is not a reason`, async (t) => {
    const pr = anOpenPr(t, body);
    assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), blockedBy(42));
  });
}

test("adding the reason unblocks the same grading", async (t) => {
  const pr = anOpenPr(t);
  const grading = gradedWith([gap("src/poll.py", 42)]);
  assert.deepEqual(await pr.check(grading), blockedBy(42));
  pr.rewriteBody(`${LEFT}\`src/poll.py:42\` only rewords a log message`);
  assert.deepEqual(await pr.check(grading), PASSED);
});

test("a reason's next line that starts with code stays part of it", async (t) => {
  const pr = anOpenPr(t, `${LEFT}\`src/poll.py:42\` logs only\n  \`retry()\` is never called`);
  assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), PASSED);
  assert.match(pr.comments[0] ?? "", /logs only `retry\(\)` is never called/);
});

test("a reason for a path with a space answers its gap", async (t) => {
  const pr = anOpenPr(t, `${LEFT}\`docs/my notes.py:42\` only rewords a log message`);
  assert.deepEqual(await pr.check(gradedWith([gap("docs/my notes.py", 42)])), PASSED);
});

test("a reason's next line that starts with dotted code stays part of it", async (t) => {
  const pr = anOpenPr(t, `${LEFT}\`src/poll.py:42\` reads only\n  \`os.environ\` at start`);
  assert.deepEqual(await pr.check(gradedWith([gap("src/poll.py", 42)])), PASSED);
  assert.match(pr.comments[0] ?? "", /reads only `os\.environ` at start/);
});
