// Deterministic tests for the review report contract. No network, no agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReviewReport, renderReviewReport, validateReviewReport } from "./review-report.ts";
import type { ReviewOptions, ReviewReport, ReviewResult } from "./review-report.ts";

const OPTS = { repoRoot: "/Users/dev/code/child-repo", home: "/Users/dev" };

const clean = (): ReviewReport => ({
  standards: { findings: [] },
  spec: {
    criteria: [
      {
        criterion: "A repo listed twice detects each escalation once",
        met: true,
        evidence: "new duplicated-repo scenario",
      },
      {
        criterion: "Distinct repos still detected in first-listed order",
        met: true,
        evidence: "order-preserving dedup; existing scenario green",
      },
    ],
  },
  fixes: [],
  risks: ["Dedup is exact-string: entries differing only by case stay distinct (out of scope)."],
  verdict: { value: "good-as-is", reason: "no standards or spec findings" },
});
function expectOk(r: ReviewResult): Extract<ReviewResult, { ok: true }> {
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  return r;
}

const fence = (o: unknown): string => "```json\n" + JSON.stringify(o, null, 2) + "\n```";
const errs = (r: unknown, extra: ReviewOptions = {}): string[] =>
  validateReviewReport(r, { ...OPTS, fixesMade: false, ...extra });

test("the PR #85 shape: narration before the report is dropped; only the template is rendered", () => {
  const raw =
    "I'll start by reading the key inputs: the diff, the spec, and the standards.The diff is small." +
    "Let me confirm the tests pass before finalizing.The 4 tests pass (the coverage failure is only " +
    "because I ran a single test file).\n" +
    fence(clean()) +
    "\nNo fixes were needed.";
  const r = expectOk(buildReviewReport(raw, { ...OPTS, fixesMade: false }));
  assert.equal(r.verdict, "good-as-is");
  assert.match(r.body, /^## Standards\nClean\.\n/);
  for (const leak of ["I'll start", "Let me", "coverage failure"])
    assert.ok(!r.body.includes(leak), leak);
});

test("renders the one fixed template", () => {
  const r = clean();
  r.standards.findings = [
    {
      kind: "judgment",
      path: "src/app/poll.py:14",
      note: "consider a set if order stops mattering",
    },
  ];
  assert.equal(
    renderReviewReport(r),
    [
      "## Standards",
      "- **judgment** `src/app/poll.py:14` — consider a set if order stops mattering",
      "",
      "## Spec",
      "- ✅ A repo listed twice detects each escalation once — new duplicated-repo scenario",
      "- ✅ Distinct repos still detected in first-listed order — order-preserving dedup; existing scenario green",
      "",
      "## Fixes applied",
      "None.",
      "",
      "## Judgment calls / risks for the human",
      "- Dedup is exact-string: entries differing only by case stay distinct (out of scope).",
      "",
      "**Verdict: good-as-is** — no standards or spec findings",
    ].join("\n"),
  );
});

test("a blocking finding can never be good-as-is (the rule the prompt alone used to carry)", () => {
  const r = clean();
  r.standards.findings = [{ kind: "blocking", path: "src/a.py", note: "breaks the port boundary" }];
  assert.ok(errs(r).some((e) => e.includes("requires changes-required (got good-as-is)")));
  r.verdict = { value: "changes-required", reason: "boundary violation" };
  assert.deepEqual(errs(r), []);
});

test("an unmet spec criterion requires changes-required; changes-required needs a reason to exist", () => {
  const r = clean();
  r.spec.criteria[0]!.met = false;
  assert.ok(errs(r).some((e) => e.includes("requires changes-required")));
  const r2 = clean();
  r2.verdict = { value: "changes-required", reason: "?" };
  assert.ok(
    errs(r2).includes(
      "verdict.value: changes-required needs a blocking finding or an unmet criterion",
    ),
  );
});

test("the report must match what the runner observed: fix commits ⇔ fixes listed", () => {
  const claimsNone = clean();
  assert.ok(
    errs(claimsNone, { fixesMade: true }).includes(
      "fixes: empty, but the agent committed fixes on the branch",
    ),
  );
  const claimsSome = clean();
  claimsSome.fixes = [{ path: "src/a.py", note: "renamed helper" }];
  claimsSome.verdict = { value: "fixed", reason: "one rename" };
  assert.ok(
    errs(claimsSome, { fixesMade: false }).includes(
      "fixes: lists fixes, but the agent committed nothing",
    ),
  );
  assert.deepEqual(errs(claimsSome, { fixesMade: true }), []);
});

test("verdict/fixes consistency: fixed needs fixes; good-as-is can't carry fixes; a 'fixed' finding needs a fix", () => {
  const a = clean();
  a.verdict = { value: "fixed", reason: "x" };
  assert.ok(errs(a).includes("verdict.value: fixed requires at least one entry in fixes"));
  const b = clean();
  b.fixes = [{ path: "src/a.py", note: "x" }];
  assert.ok(
    errs(b, { fixesMade: true }).includes(
      "verdict.value: good-as-is contradicts a non-empty fixes list",
    ),
  );
  const c = clean();
  c.standards.findings = [{ kind: "fixed", path: "src/a.py", note: "x" }];
  assert.ok(errs(c).includes("standards.findings: a 'fixed' finding requires an entry in fixes"));
});

test("shape rules: at least one spec criterion, enums, caps, repo-relative paths, no host paths", () => {
  const r = {
    ...clean(),
    spec: { criteria: [] },
    standards: {
      findings: [
        { kind: "nit", path: "/Users/dev/code/child-repo/src/a.py", note: "x".repeat(301) },
      ],
    },
    risks: ["see ~/notes"],
  };
  const e = validateReviewReport(r, OPTS);
  assert.ok(e.includes("spec.criteria: 0 items, allowed 1–15"));
  assert.ok(e.includes("standards.findings[0].kind: must be one of blocking | fixed | judgment"));
  assert.ok(
    e.includes("standards.findings[0].path: must be repo-relative like src/x.py or src/x.py:10-20"),
  );
  assert.ok(e.includes("standards.findings[0].note: 301 chars, max 300"));
  assert.ok(e.includes("risks[0]: contains a local/absolute path"));
});

test("a finding may omit its path (a cross-cutting note)", () => {
  const r = clean();
  r.standards.findings = [
    { kind: "judgment", path: null, note: "naming could follow the glossary more closely" },
  ];
  assert.deepEqual(errs(r), []);
  assert.match(renderReviewReport(r), /- \*\*judgment\*\* naming could follow/);
});

test("no json block → not ok", () => {
  assert.deepEqual(buildReviewReport("## Standards\nClean.\n## Spec\nClean.", OPTS), {
    ok: false,
    errors: ["no ```json block in the agent output"],
  });
});
