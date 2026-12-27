import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildRetroReport,
  rankProposals,
  renderRetroReport,
  retroJsonSchema,
} from "./retro-report.ts";
import type { RetroProposal, RetroReport, RetroResult } from "./retro-report.ts";

const OPTS = { repoRoot: "/Users/dev/code/child-repo", home: "/Users/dev" };

const proposal = (over: Partial<RetroProposal> = {}): RetroProposal => ({
  title: "Lint bans bare except",
  layer: "automated-check",
  repo: "owner/child-repo",
  problem: "Review fixed a bare except the implementer wrote.",
  evidence: [{ cites: "review run 123", happened: "fixed src/app/poll.py:14, a bare except" }],
  change: "Enable ruff rule E722 in pyproject.toml.",
  paths: ["pyproject.toml"],
  impact: { level: "medium", reason: "one redone review turn per occurrence, about $0.40" },
  effort: { size: "S", reason: "one line of lint config" },
  aspects: ["quality"],
  worth_a_ticket: true,
  ...over,
});

const clean = (): RetroReport => ({
  summary: "One review catch could move to an automated check.",
  proposals: [proposal()],
});

function expectOk(r: RetroResult): Extract<RetroResult, { ok: true }> {
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  return r;
}

const errs = (r: unknown): string[] => {
  const out = buildRetroReport(JSON.stringify(r), OPTS);
  return out.ok ? [] : out.errors;
};

test("a valid report on stdout renders the body and the ranked proposals", () => {
  const r = expectOk(buildRetroReport(JSON.stringify(clean()), OPTS));
  assert.equal(r.proposals.length, 1);
  assert.match(r.body, /^One review catch could move to an automated check\.\n/);
  assert.match(r.body, /\n### Lint bans bare except\n/);
});

test("a report with no proposals is valid", () => {
  const r = expectOk(
    buildRetroReport(JSON.stringify({ summary: "Clean cycle.", proposals: [] }), OPTS),
  );
  assert.deepEqual(r.proposals, []);
  assert.match(r.body, /\n## Worth building\nNone worth building\.$/);
});

test("a proposal can name ticket-writing or ticket quality as its layer", () => {
  for (const layer of ["ticket-writing", "ticket-quality"] as const) {
    assert.deepEqual(errs({ ...clean(), proposals: [proposal({ layer })] }), []);
  }
});

test("a proposal missing impact, effort or their reasons fails closed", () => {
  const cases: [string, (p: Record<string, unknown>) => void][] = [
    ["proposals[0].impact", (p) => delete p.impact],
    ["proposals[0].effort", (p) => delete p.effort],
    ["proposals[0].impact.reason", (p) => delete (p.impact as Record<string, unknown>).reason],
    ["proposals[0].effort.reason", (p) => delete (p.effort as Record<string, unknown>).reason],
  ];
  for (const [path, drop] of cases) {
    const p = structuredClone(proposal()) as unknown as Record<string, unknown>;
    drop(p);
    const e = errs({ ...clean(), proposals: [p] });
    assert.ok(
      e.some((x) => x.startsWith(`${path}:`)),
      `${path}: ${JSON.stringify(e)}`,
    );
  }
});

test("shape violations fail closed: bad enum, unknown field, no evidence, bad repo, no or absolute paths", () => {
  const p = proposal() as unknown as Record<string, unknown>;
  const e = errs({
    summary: "x",
    proposals: [
      { ...p, layer: "vibes" },
      { ...p, extra: 1 },
      { ...p, evidence: [] },
      { ...p, repo: "child-repo" },
      { ...p, paths: [] },
      { ...p, paths: ["/etc/passwd"] },
    ],
  });
  for (const prefix of [
    "proposals[0].layer",
    "proposals[1]",
    "proposals[2].evidence",
    "proposals[3].repo",
    "proposals[4].paths",
    "proposals[5].paths[0]",
  ]) {
    assert.ok(
      e.some((x) => x.startsWith(prefix)),
      `${prefix}: ${JSON.stringify(e)}`,
    );
  }
});

test("stdout that is not exactly JSON fails closed", () => {
  const r = buildRetroReport("## Proposals\nNone.", OPTS);
  assert.ok(!r.ok && /not valid JSON/.test(r.errors[0] ?? ""));
});

test("a local path in any text fails the leak check", () => {
  const r = clean();
  r.summary = "see /Users/dev/code/child-repo/notes";
  assert.deepEqual(errs(r), ["summary: contains a local/absolute path"]);
});

test("proposals rank worth building first, then by impact over effort, then impact", () => {
  const ps = [
    proposal({ title: "low-S", impact: { level: "low", reason: "r" } }),
    proposal({
      title: "high-L",
      impact: { level: "high", reason: "r" },
      effort: { size: "L", reason: "r" },
    }),
    proposal({ title: "high-S", impact: { level: "high", reason: "r" } }),
    proposal({
      title: "skip-high-S",
      impact: { level: "high", reason: "r" },
      worth_a_ticket: false,
    }),
    proposal({ title: "medium-M", effort: { size: "M", reason: "r" } }),
  ];
  assert.deepEqual(
    rankProposals(ps).map((p) => p.title),
    ["high-S", "high-L", "medium-M", "low-S", "skip-high-S"],
  );
});

test("renders each proposal with impact and effort on its first line", () => {
  const r = clean();
  r.proposals.push(
    proposal({
      title: "Shorter ticket index",
      layer: "tooling",
      worth_a_ticket: false,
      impact: { level: "low", reason: "about a cent per run; starves duplicate matching" },
      effort: { size: "M", reason: "index format and its tests" },
    }),
  );
  assert.equal(
    renderRetroReport(r),
    [
      "One review catch could move to an automated check.",
      "",
      "## Worth building",
      "",
      "### Lint bans bare except",
      "**Impact: medium** — one redone review turn per occurrence, about $0.40 · **Effort: S** — one line of lint config",
      "",
      "- **Layer:** automated-check",
      "- **Repo:** owner/child-repo",
      "- **Problem:** Review fixed a bare except the implementer wrote.",
      "- **Evidence:**",
      "  - review run 123: fixed src/app/poll.py:14, a bare except",
      "- **Change:** Enable ruff rule E722 in pyproject.toml.",
      "- **Paths:** `pyproject.toml`",
      "",
      "## Not worth building",
      "",
      "### Shorter ticket index",
      "**Impact: low** — about a cent per run; starves duplicate matching · **Effort: M** — index format and its tests",
      "",
      "- **Layer:** tooling",
      "- **Repo:** owner/child-repo",
      "- **Problem:** Review fixed a bare except the implementer wrote.",
      "- **Evidence:**",
      "  - review run 123: fixed src/app/poll.py:14, a bare except",
      "- **Change:** Enable ruff rule E722 in pyproject.toml.",
      "- **Paths:** `pyproject.toml`",
    ].join("\n"),
  );
});

test("a report with nothing worth building says so above the rest", () => {
  const r = clean();
  r.proposals = [proposal({ title: "Skip", worth_a_ticket: false })];
  assert.match(
    renderRetroReport(r),
    /\n## Worth building\nNone worth building\.\n\n## Not worth building\n\n### Skip\n/,
  );
});

test("the CLI gets a JSON Schema derived from the same schema", () => {
  const s = JSON.parse(retroJsonSchema);
  assert.equal(s.additionalProperties, false);
  assert.deepEqual(s.required, ["summary", "proposals"]);
  const item = s.properties.proposals.items;
  assert.ok(item.properties.layer.enum.includes("ticket-quality"));
  assert.deepEqual(item.properties.impact.required, ["level", "reason"]);
  assert.match(s.properties.proposals.description, /none is left out/);
});
