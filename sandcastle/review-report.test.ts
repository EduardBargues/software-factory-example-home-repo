import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReviewReport, renderReviewReport, reviewJsonSchema } from "./review-report.ts";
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

const errs = (r: unknown, extra: ReviewOptions = {}): string[] => {
  const out = buildReviewReport(JSON.stringify(r), { ...OPTS, fixesMade: false, ...extra });
  return out.ok ? [] : out.errors;
};
const hasError = (e: string[], prefix: string): boolean => e.some((x) => x.startsWith(prefix));

test("a valid report on stdout renders the comment and returns the verdict", () => {
  const r = expectOk(buildReviewReport(JSON.stringify(clean()), { ...OPTS, fixesMade: false }));
  assert.equal(r.verdict, "good-as-is");
  assert.match(r.body, /^## Standards\nClean\.\n/);
  assert.match(r.body, /\n\*\*Verdict: good-as-is\*\* — no standards or spec findings$/);
});

test("the CLI gets a JSON Schema derived from the same schema, with field meanings", () => {
  const s = JSON.parse(reviewJsonSchema);
  assert.equal(s.additionalProperties, false);
  assert.deepEqual(s.properties.verdict.properties.value.enum, [
    "good-as-is",
    "fixed",
    "changes-required",
  ]);
  assert.equal(s.properties.spec.properties.criteria.minItems, 1);
  assert.equal(s.properties.spec.properties.criteria.maxItems, 15);
  assert.match(s.properties.verdict.properties.value.description, /changes-required: there is/);
  assert.match(s.properties.fixes.description, /checks it against the branch/);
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

test("stdout that is not exactly JSON fails closed", () => {
  for (const raw of [
    "",
    "## Standards\nClean.\n## Spec\nClean.",
    "```json\n" + JSON.stringify(clean()) + "\n```",
  ]) {
    const r = buildReviewReport(raw, OPTS);
    assert.ok(!r.ok && r.errors.length === 1 && /not valid JSON/.test(r.errors[0] ?? ""), raw);
  }
});

test("shape violations fail closed: no criterion, bad enum, unknown field, caps, paths", () => {
  const r = {
    ...clean(),
    extra: 1,
    spec: { criteria: [] },
    standards: {
      findings: [
        { kind: "nit", path: "/Users/dev/code/child-repo/src/a.py", note: "x".repeat(301) },
      ],
    },
    fixes: [{ path: "../outside.py", note: "x" }],
  };
  const e = errs(r);
  assert.ok(hasError(e, "spec.criteria:"), JSON.stringify(e));
  assert.ok(hasError(e, "standards.findings[0].kind:"), JSON.stringify(e));
  assert.ok(
    e.includes("standards.findings[0].path: must be repo-relative like src/x.py or src/x.py:10-20"),
    JSON.stringify(e),
  );
  assert.ok(
    e.includes("fixes[0].path: must be repo-relative like src/x.py or src/x.py:10-20"),
    JSON.stringify(e),
  );
  assert.ok(hasError(e, "standards.findings[0].note:"), JSON.stringify(e));
  assert.ok(
    e.some((x) => x.includes("extra")),
    JSON.stringify(e),
  );
  assert.ok(hasError(errs({ ...clean(), risks: Array(6).fill("r") }), "risks:"));
  assert.ok(
    hasError(
      errs({ ...clean(), verdict: { value: "good-as-is", reason: "  " } }),
      "verdict.reason: required non-empty string",
    ),
  );
});

test("consistency: a blocking finding requires changes-required", () => {
  const r = clean();
  r.standards.findings = [{ kind: "blocking", path: "src/a.py", note: "breaks the port boundary" }];
  assert.deepEqual(errs(r), [
    "verdict.value: a blocking finding or an unmet criterion requires changes-required (got good-as-is)",
  ]);
  r.verdict = { value: "changes-required", reason: "boundary violation" };
  assert.deepEqual(errs(r), []);
});

test("consistency: an unmet criterion requires changes-required", () => {
  const r = clean();
  r.spec.criteria[0]!.met = false;
  assert.deepEqual(errs(r), [
    "verdict.value: a blocking finding or an unmet criterion requires changes-required (got good-as-is)",
  ]);
});

test("consistency: changes-required needs a blocking finding or an unmet criterion", () => {
  const r = clean();
  r.verdict = { value: "changes-required", reason: "?" };
  assert.deepEqual(errs(r), [
    "verdict.value: changes-required needs a blocking finding or an unmet criterion",
  ]);
});

test("consistency: fixed needs fixes", () => {
  const r = clean();
  r.verdict = { value: "fixed", reason: "x" };
  assert.deepEqual(errs(r), ["verdict.value: fixed requires at least one entry in fixes"]);
});

test("consistency: good-as-is can't carry fixes", () => {
  const r = clean();
  r.fixes = [{ path: "src/a.py", note: "x" }];
  assert.deepEqual(errs(r, { fixesMade: true }), [
    "verdict.value: good-as-is contradicts a non-empty fixes list",
  ]);
});

test("consistency: a 'fixed' finding needs a fix", () => {
  const r = clean();
  r.standards.findings = [{ kind: "fixed", path: "src/a.py", note: "x" }];
  assert.deepEqual(errs(r), ["standards.findings: a 'fixed' finding requires an entry in fixes"]);
});

test("the report must match what the runner observed: fix commits ⇔ fixes listed", () => {
  assert.deepEqual(errs(clean(), { fixesMade: true }), [
    "fixes: empty, but the agent committed fixes on the branch",
  ]);
  const claimsSome = clean();
  claimsSome.fixes = [{ path: "src/a.py", note: "renamed helper" }];
  claimsSome.verdict = { value: "fixed", reason: "one rename" };
  assert.deepEqual(errs(claimsSome, { fixesMade: false }), [
    "fixes: lists fixes, but the agent committed nothing",
  ]);
  assert.deepEqual(errs(claimsSome, { fixesMade: true }), []);
});

test("leak pass fails closed on local paths, the repo root, the home dir and HTML in any string", () => {
  const r = clean();
  r.risks = ["see ~/notes", "<details>hidden</details>"];
  r.verdict.reason = "ok per /Users/dev/code/child-repo layout";
  assert.deepEqual(errs(r), [
    "risks[0]: contains a local/absolute path",
    "risks[1]: HTML/tags are not allowed",
    "verdict.reason: contains a local/absolute path",
  ]);
});

test("a finding may have a null path (a cross-cutting note)", () => {
  const r = clean();
  r.standards.findings = [
    { kind: "judgment", path: null, note: "naming could follow the glossary more closely" },
  ];
  assert.deepEqual(errs(r), []);
  assert.match(renderReviewReport(r), /- \*\*judgment\*\* naming could follow/);
});

test("rendering neutralises structure-breaking input: newlines collapsed, @mentions can't notify", () => {
  const r = clean();
  r.verdict.reason = "line one\n## Injected heading\nping @someone";
  const out = renderReviewReport(r);
  assert.ok(!out.includes("\n## Injected"));
  assert.ok(out.includes("@​someone"));
});
