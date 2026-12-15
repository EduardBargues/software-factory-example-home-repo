// Deterministic tests for the explore report: parse the agent's JSON, validate, render the ONE
// template. No network, no agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildExploreReport,
  parseReportJson,
  renderReport,
  validateReport,
} from "./explore-report.ts";
import type { ExploreReport, ExploreResult } from "./explore-report.ts";

const OPTS = { repoRoot: "/Users/dev/code/child-repo", home: "/Users/dev" };

const valid = (): ExploreReport => ({
  request:
    "Poll each configured repo once, so a repo listed twice doesn't detect its escalations twice.",
  where: [
    {
      path: "src/app/use_cases/poll.py:14-21",
      note: "the poll pass iterates the repo list directly",
    },
    { path: "tests/test_poll.py", note: "add one duplicated-repo scenario" },
  ],
  blast_radius: { level: "small", note: "one pure function; callers unchanged" },
  door: { type: "two-way", note: "trivially revertible" },
  size: { prs: 1, note: "dedupe the list preserving order + one scenario" },
  readiness: { ready: true, gaps: [] },
  risks: [],
  verdict: { value: "easy-call", reason: "well-scoped, one small PR, low risk" },
});
function expectOk(r: ExploreResult): Extract<ExploreResult, { ok: true }> {
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  return r;
}

const fence = (o: unknown): string => "```json\n" + JSON.stringify(o, null, 2) + "\n```";

test("the #83 shape: narration before + a sub-agent summary and a restated verdict after → only the template", () => {
  const raw =
    "I'll start by reading the ticket file.Perfect! Let me check the tests:" +
    fence(valid()) +
    "## Summary: Polling Logic\n- File: /Users/dev/code/child-repo/src/app/main.py\nSLACK_BOT_TOKEN (required)\n" +
    "The Explore agent confirms my analysis.\n**VERDICT: easy-call — ready**";
  const r = expectOk(buildExploreReport(raw, OPTS));
  assert.equal(r.verdict, "easy-call");
  assert.match(r.comment, /^## Request\n/);
  assert.match(r.comment, /\nVERDICT: easy-call — well-scoped, one small PR, low risk$/);
  assert.equal(r.comment.match(/VERDICT:/g)?.length, 1);
  for (const leak of ["I'll start", "## Summary", "SLACK_BOT_TOKEN", "/Users/", "Explore agent"]) {
    assert.ok(!r.comment.includes(leak), `comment contains ${JSON.stringify(leak)}`);
  }
});

test("renders the one fixed template, section by section", () => {
  assert.equal(
    renderReport(valid()),
    [
      "## Request",
      "Poll each configured repo once, so a repo listed twice doesn't detect its escalations twice.",
      "",
      "## Where",
      "- `src/app/use_cases/poll.py:14-21` — the poll pass iterates the repo list directly",
      "- `tests/test_poll.py` — add one duplicated-repo scenario",
      "",
      "## Blast radius",
      "**small** — one pure function; callers unchanged",
      "",
      "## Door",
      "**two-way** — trivially revertible",
      "",
      "## Size",
      "**1 PR** — dedupe the list preserving order + one scenario",
      "",
      "## Readiness",
      "**Ready**",
      "",
      "## Risks / open questions",
      "None.",
      "",
      "VERDICT: easy-call — well-scoped, one small PR, low risk",
    ].join("\n"),
  );
});

test("the LAST json block wins (a draft earlier in the output is ignored)", () => {
  const draft = { ...valid(), verdict: { value: "blocked", reason: "draft" } };
  const r = expectOk(buildExploreReport(fence(draft) + "\nrevised:\n" + fence(valid()), OPTS));
  assert.equal(r.verdict, "easy-call");
});

test("no json block / invalid JSON → not ok, nothing to post", () => {
  assert.deepEqual(buildExploreReport("## Request\nVERDICT: easy-call — markdown only", OPTS), {
    ok: false,
    errors: ["no ```json block in the agent output"],
  });
  assert.match(parseReportJson("```json\n{ nope }\n```").error ?? "", /not valid JSON/);
});

test("rejects missing fields, bad enums, unknown fields", () => {
  const r: Record<string, unknown> = {
    ...valid(),
    extra: 1,
    door: { type: "revolving", note: "x" },
  };
  delete r.request;
  const errs = validateReport(r, OPTS);
  assert.ok(errs.includes("request: required non-empty string"));
  assert.ok(errs.includes("door.type: must be one of one-way | two-way"));
  assert.ok(errs.includes("extra: unknown field"));
  assert.ok(
    validateReport({ ...valid(), verdict: { value: "maybe", reason: "x" } }).some((e) =>
      e.startsWith("verdict.value"),
    ),
  );
});

test("rejects local/absolute paths anywhere, and non-repo-relative 'where' paths", () => {
  const leaky = valid();
  leaky.risks = ["see /Users/dev/code/child-repo/.sandcastle/worktrees/b/src/a.py"];
  leaky.where[0]!.path = "/Users/dev/code/child-repo/src/a.py";
  leaky.where[1]!.path = "../outside.py";
  const errs = validateReport(leaky, OPTS);
  assert.ok(errs.includes("risks[0]: contains a local/absolute path"));
  assert.ok(errs.includes("where[0].path: must be repo-relative like src/x.py or src/x.py:10-20"));
  assert.ok(errs.includes("where[1].path: must be repo-relative like src/x.py or src/x.py:10-20"));
  const home = valid();
  home.request = "edit ~/notes first";
  assert.ok(validateReport(home, OPTS).includes("request: contains a local/absolute path"));
});

test("caps keep it a short report: long text and too many items are rejected", () => {
  const big = valid();
  big.request = "x".repeat(501);
  big.risks = Array(6).fill("r");
  const errs = validateReport(big, OPTS);
  assert.ok(errs.includes("request: 501 chars, max 500"));
  assert.ok(errs.includes("risks: 6 items, allowed 0–5"));
});

test("internal consistency: easy-call can't be not-ready; not-ready must name a gap", () => {
  const r = valid();
  r.readiness = { ready: false, gaps: [] };
  const errs = validateReport(r, OPTS);
  assert.ok(errs.includes("verdict.value: easy-call contradicts readiness.ready=false"));
  assert.ok(errs.includes("readiness.gaps: a not-ready ticket must name at least one gap"));
});

test("rendering neutralises structure-breaking input: newlines collapsed, @mentions can't notify, HTML rejected", () => {
  const r = valid();
  r.request = "line one\n## Injected heading\nping @someone";
  r.risks = ["needs @team-x to decide"];
  const out = renderReport(r);
  assert.ok(!out.includes("\n## Injected"), "a newline in a field must not create a heading");
  assert.ok(out.includes("@\u200bsomeone") && out.includes("@\u200bteam-x"));
  const html = valid();
  html.risks = ["<details>hidden</details>"];
  assert.ok(validateReport(html, OPTS).includes("risks[0]: HTML/tags are not allowed"));
});

test("not-ready reports render their gaps and risks as bullets", () => {
  const r = valid();
  r.readiness = { ready: false, gaps: ["no acceptance criteria"] };
  r.risks = ["scope unclear"];
  r.verdict = { value: "needs-a-human", reason: "underspecified" };
  const out = expectOk(buildExploreReport(fence(r), OPTS));
  assert.ok(out.comment.includes("## Readiness\n**Not ready**\n- no acceptance criteria"));
  assert.ok(out.comment.includes("## Risks / open questions\n- scope unclear"));
  assert.equal(out.verdict, "needs-a-human");
});
