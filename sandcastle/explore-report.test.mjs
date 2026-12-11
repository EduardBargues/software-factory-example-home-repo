// Deterministic tests for what the explore runner POSTS (explore-report.mjs). No network, no agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractExploreReport, sanitizePaths, verdictValue } from "./explore-report.mjs";

// Real haiku stdout from grill-bot #81 (the leak that motivated this), user path anonymised.
const RAW_81 = readFileSync(new URL("./test-fixtures/explore-81.raw.md", import.meta.url), "utf8");
const OPTS = { repoRoot: "/Users/dev/code/grill-bot", home: "/Users/dev" };

test("#81 real output: posts only Request → VERDICT, no transcript, no local paths", () => {
  const r = extractExploreReport(RAW_81, OPTS);
  assert.match(r, /^## Request\n/);
  assert.match(r, /\nVERDICT: easy-call — .*ready to implement\.$/);
  for (const leak of ["/Users/", "function_results", "I'll begin", "Waiting for the Explore agent", "## 1. IssueRef"]) {
    assert.ok(!r.includes(leak), `report still contains ${JSON.stringify(leak)}`);
  }
  for (const section of ["## Where", "## Blast radius", "## Door", "## Size", "## Readiness", "## Risks"]) {
    assert.ok(r.includes(section), `report lost ${section}`);
  }
  assert.equal(verdictValue(r), "easy-call");
});

test("already-clean output passes through unchanged", () => {
  const clean = "## Request\nDo X.\n\n## Where\n- `src/a.py:1`\n\nVERDICT: blocked — need Y.";
  assert.equal(extractExploreReport(clean, OPTS), clean);
});

test("takes the LAST Request heading before the final verdict; drops trailing chatter", () => {
  const raw =
    "**Request** draft one\nVERDICT: needs-a-human — draft\n\n" +
    "1. **Request** — final ask\n2. **Where** — `x.py:3`\nVERDICT: easy-call — ok\n\nHope this helps!";
  const r = extractExploreReport(raw, OPTS);
  assert.equal(r, "1. **Request** — final ask\n2. **Where** — `x.py:3`\nVERDICT: easy-call — ok");
  assert.equal(verdictValue(r), "easy-call");
});

test("narration containing lowercase 'request' is not mistaken for the heading", () => {
  const raw = "request the ticket first.\n## Request\nAsk.\nVERDICT: easy-call — ok";
  assert.equal(extractExploreReport(raw, OPTS), "## Request\nAsk.\nVERDICT: easy-call — ok");
});

test("heading glued onto a narration line (seen live on the #81 re-run) is still found", () => {
  const raw = "I'll start by reading the ticket to understand the request.## Request\n\nAsk.\n\nVERDICT: easy-call — ok";
  assert.equal(extractExploreReport(raw, OPTS), "## Request\n\nAsk.\n\nVERDICT: easy-call — ok");
});

test("backticked verdict still parses (T5 robustness)", () => {
  assert.equal(verdictValue("## Request\nA\n`VERDICT: blocked — y`"), "blocked");
  assert.equal(verdictValue("## Request\nA\nVERDICT: `needs-a-human` — z"), "needs-a-human");
});

test("no verdict: keep everything (caller applies no label) but still sanitise paths", () => {
  const raw = "Something went wrong in /Users/dev/code/grill-bot/.sandcastle/worktrees/sandcastle-explore-issue-9/src/a.py";
  const r = extractExploreReport(raw, OPTS);
  assert.equal(r, "Something went wrong in src/a.py");
  assert.equal(verdictValue(r), null);
});

test("sanitizePaths: worktree → repo-relative, repo root → relative, home → ~", () => {
  const t =
    "`/Users/dev/code/grill-bot/.sandcastle/worktrees/b-1/src/m.py:24` " +
    "/Users/dev/code/grill-bot/tests/t.py /Users/dev/other/thing";
  assert.equal(sanitizePaths(t, OPTS), "`src/m.py:24` tests/t.py ~/other/thing");
});
