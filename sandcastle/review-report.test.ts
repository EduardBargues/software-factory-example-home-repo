import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReviewReport, renderReviewReport, reviewJsonSchema } from "./review-report.ts";
import type { AgentReport, ReviewOptions, ReviewResult } from "./review-report.ts";

const GRADED = { result: "graded", score: 85 } as const;
const OPTS = { repoRoot: "/Users/dev/code/child-repo", home: "/Users/dev", grading: GRADED };

const clean = (): AgentReport => ({
  fixed: [],
  left: [
    {
      kind: "risk",
      path: null,
      note: "Dedup is exact-string: entries differing only by case stay distinct (out of scope).",
    },
  ],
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
  verdict: { reason: "no standards or spec findings" },
});
function expectOk(r: ReviewResult): Extract<ReviewResult, { ok: true }> {
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  return r;
}

const errs = (r: unknown, extra: Partial<ReviewOptions> = {}): string[] => {
  const out = buildReviewReport(JSON.stringify(r), { ...OPTS, fixesMade: false, ...extra });
  return out.ok ? [] : out.errors;
};
const hasError = (e: string[], prefix: string): boolean => e.some((x) => x.startsWith(prefix));

test("a valid report on stdout renders the comment and returns the verdict", () => {
  const r = expectOk(buildReviewReport(JSON.stringify(clean()), { ...OPTS, fixesMade: false }));
  assert.equal(r.verdict, "good-as-is");
  assert.match(r.body, /^## Fixed\nNothing\.\n/);
  assert.match(r.body, /\n\*\*Verdict: good-as-is\*\* — no standards or spec findings$/);
});

test("the CLI gets a JSON Schema derived from the same schema, with field meanings", () => {
  const s = JSON.parse(reviewJsonSchema);
  assert.equal(s.additionalProperties, false);
  assert.deepEqual(Object.keys(s.properties.verdict.properties), ["reason"]);
  assert.equal(s.properties.spec.properties.criteria.minItems, 1);
  assert.equal(s.properties.spec.properties.criteria.maxItems, 15);
  assert.match(s.properties.verdict.description, /the runner derives it from/);
  assert.match(s.properties.fixed.description, /checks it against the branch/);
  assert.equal(s.properties.risks, undefined);
  assert.equal(s.properties.standards, undefined);
});

test("renders what was fixed apart from what was left, each once", () => {
  const r = clean();
  r.fixed = [{ path: "src/app/poll.py:20-24", note: "extracted the dedup into a helper" }];
  r.left.unshift({
    kind: "judgment",
    path: "src/app/poll.py:14",
    note: "consider a set if order stops mattering",
  });
  r.verdict = { reason: "one extraction" };
  assert.equal(
    renderReviewReport({ ...r, grading: GRADED }),
    [
      "## Fixed",
      "- `src/app/poll.py:20-24` — extracted the dedup into a helper",
      "",
      "## Left for a human",
      "- **judgment** `src/app/poll.py:14` — consider a set if order stops mattering",
      "- **risk** Dedup is exact-string: entries differing only by case stay distinct (out of scope).",
      "",
      "## Spec",
      "- ✅ A repo listed twice detects each escalation once — new duplicated-repo scenario",
      "- ✅ Distinct repos still detected in first-listed order — order-preserving dedup; existing scenario green",
      "",
      "**Test grading:** graded, mutation score 85%",
      "",
      "**Verdict: fixed** — one extraction",
    ].join("\n"),
  );
});

test("empty fixed and left lists render as Nothing", () => {
  const r = clean();
  r.left = [];
  const out = renderReviewReport({ ...r, grading: GRADED });
  assert.match(out, /^## Fixed\nNothing\.\n\n## Left for a human\nNothing\.\n/);
});

test("a finding listed as both fixed and left fails closed", () => {
  const r = clean();
  r.fixed = [{ path: "src/a.py:3", note: "renamed helper" }];
  r.left = [{ kind: "judgment", path: "src/a.py:3", note: "renamed helper" }];
  r.verdict = { reason: "one rename" };
  assert.deepEqual(errs(r, { fixesMade: true }), [
    "left[0]: repeats fixed[0]; list a finding once",
  ]);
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

test("JSON that is not an object is refused as a whole", () => {
  for (const raw of ["null", "[]", '"clean"', "7"]) {
    const r = buildReviewReport(raw, OPTS);
    assert.ok(!r.ok && r.errors.length === 1 && r.errors[0]?.startsWith("(report): "), raw);
  }
});

test("shape violations fail closed: no criterion, bad enum, unknown field, caps, paths", () => {
  const r = {
    ...clean(),
    extra: 1,
    spec: { criteria: [] },
    left: [{ kind: "nit", path: "/Users/dev/code/child-repo/src/a.py", note: "x".repeat(301) }],
    fixed: [{ path: "../outside.py", note: "x" }],
  };
  const e = errs(r);
  assert.ok(hasError(e, "spec.criteria:"), JSON.stringify(e));
  assert.ok(hasError(e, "left[0].kind:"), JSON.stringify(e));
  assert.ok(
    e.includes("left[0].path: must be repo-relative like src/x.py or src/x.py:10-20"),
    JSON.stringify(e),
  );
  assert.ok(
    e.includes("fixed[0].path: must be repo-relative like src/x.py or src/x.py:10-20"),
    JSON.stringify(e),
  );
  assert.ok(hasError(e, "left[0].note:"), JSON.stringify(e));
  assert.ok(
    e.some((x) => x.includes("extra")),
    JSON.stringify(e),
  );
  assert.ok(
    hasError(
      errs({ ...clean(), left: Array(16).fill({ kind: "risk", path: null, note: "r" }) }),
      "left:",
    ),
  );
  assert.ok(
    hasError(
      errs({ ...clean(), verdict: { reason: "  " } }),
      "verdict.reason: required non-empty string",
    ),
  );
});

const verdictOf = (r: AgentReport, fixesMade: boolean): ReviewResult =>
  buildReviewReport(JSON.stringify(r), { ...OPTS, fixesMade });

test("an unmet criterion makes the verdict changes-required, even with fixes", () => {
  const r = clean();
  r.fixed = [{ path: "src/a.py", note: "renamed helper" }];
  r.spec.criteria[0]!.met = false;
  const out = expectOk(verdictOf(r, true));
  assert.equal(out.verdict, "changes-required");
  assert.match(out.body, /\*\*Verdict: changes-required\*\*/);
});

test("a blocking finding makes the verdict changes-required", () => {
  const r = clean();
  r.left = [{ kind: "blocking", path: "src/a.py", note: "breaks the port boundary" }];
  assert.equal(expectOk(verdictOf(r, false)).verdict, "changes-required");
});

test("a security problem left unfixed makes the verdict changes-required, shown as its own kind", () => {
  const r = clean();
  r.fixed = [{ path: "src/a.py", note: "renamed helper" }];
  r.left = [
    {
      kind: "security",
      path: "src/a.py:7",
      note: "a ticket title reaches the shell; its author can run commands",
    },
    { kind: "risk", path: null, note: "the old title format stays in past logs" },
  ];
  const out = expectOk(verdictOf(r, true));
  assert.equal(out.verdict, "changes-required");
  assert.match(
    out.body,
    /\n- \*\*security\*\* `src\/a\.py:7` — a ticket title reaches the shell; its author can run commands\n/,
  );
});

test("a cross-cutting security finding makes the verdict changes-required, without fixes and after other findings", () => {
  const r = clean();
  r.left.push({
    kind: "security",
    path: null,
    note: "anyone who can comment gets a token that can push",
  });
  assert.equal(expectOk(verdictOf(r, false)).verdict, "changes-required");
});

test("a breakage outside the diff left unfixed makes the verdict changes-required, shown as its own kind", () => {
  const r = clean();
  r.fixed = [{ path: "src/a.py", note: "renamed helper" }];
  r.left = [
    {
      kind: "impact",
      path: "src/b.py:12",
      note: "still calls the old helper name; running it raises AttributeError",
    },
    { kind: "risk", path: null, note: "child repos use the renamed helper at v0" },
  ];
  const out = expectOk(verdictOf(r, true));
  assert.equal(out.verdict, "changes-required");
  assert.match(
    out.body,
    /\n- \*\*impact\*\* `src\/b\.py:12` — still calls the old helper name; running it raises AttributeError\n/,
  );
});

test("a cross-cutting breakage makes the verdict changes-required, without fixes and after other findings", () => {
  const r = clean();
  r.left.push({
    kind: "impact",
    path: null,
    note: "child repos pass the workflow input this change removes",
  });
  assert.equal(expectOk(verdictOf(r, false)).verdict, "changes-required");
});

test("with nothing blocking or unmet, fixes make the verdict fixed", () => {
  const r = clean();
  r.fixed = [{ path: "src/a.py", note: "renamed helper" }];
  assert.equal(expectOk(verdictOf(r, true)).verdict, "fixed");
});

test("with nothing blocking, unmet or fixed, the verdict is good-as-is", () => {
  assert.equal(expectOk(verdictOf(clean(), false)).verdict, "good-as-is");
});

test("the report must match what the runner observed: fix commits ⇔ fixes listed", () => {
  assert.deepEqual(errs(clean(), { fixesMade: true }), [
    "fixed: empty, but the agent committed fixes on the branch",
  ]);
  const claimsSome = clean();
  claimsSome.fixed = [{ path: "src/a.py", note: "renamed helper" }];
  claimsSome.verdict = { reason: "one rename" };
  assert.deepEqual(errs(claimsSome, { fixesMade: false }), [
    "fixed: lists fixes, but the agent committed nothing",
  ]);
  assert.deepEqual(errs(claimsSome, { fixesMade: true }), []);
});

test("leak pass fails closed on local paths, the repo root, the home dir and HTML in any string", () => {
  const r = clean();
  r.left = [
    { kind: "risk", path: null, note: "see ~/notes" },
    { kind: "risk", path: null, note: "<details>hidden</details>" },
  ];
  r.verdict.reason = "ok per /Users/dev/code/child-repo layout";
  assert.deepEqual(errs(r), [
    "left[0].note: contains a local/absolute path",
    "left[1].note: HTML/tags are not allowed",
    "verdict.reason: contains a local/absolute path",
  ]);
});

test("a finding may have a null path (a cross-cutting note)", () => {
  const r = clean();
  r.left = [
    { kind: "judgment", path: null, note: "naming could follow the glossary more closely" },
  ];
  assert.deepEqual(errs(r), []);
  assert.match(
    renderReviewReport({ ...r, grading: GRADED }),
    /- \*\*judgment\*\* naming could follow/,
  );
});

test("rendering neutralises structure-breaking input: newlines collapsed, @mentions can't notify", () => {
  const r = clean();
  r.verdict.reason = "line one\n## Injected heading\nping @someone";
  const out = renderReviewReport({ ...r, grading: GRADED });
  assert.ok(!out.includes("\n## Injected"));
  assert.ok(out.includes("@​someone"));
});

test("the comment shows each grading", () => {
  const shown = (grading: ReviewOptions["grading"]): string =>
    expectOk(buildReviewReport(JSON.stringify(clean()), { ...OPTS, fixesMade: false, grading }))
      .body;
  assert.match(shown(GRADED), /\n\*\*Test grading:\*\* graded, mutation score 85%\n/);
  assert.match(shown({ result: "nothing-to-grade" }), /\n\*\*Test grading:\*\* nothing to grade\n/);
  assert.match(
    shown({ result: "skipped", reason: "it took <b>too</b>\nlong" }),
    /\n\*\*Test grading:\*\* skipped, it took btoo\/b long\n/,
  );
});

test("a report without the grading, or with a skip that has no reason, is refused", () => {
  assert.deepEqual(errs(clean(), { grading: undefined }), ["grading: required"]);
  assert.deepEqual(errs(clean(), { grading: { result: "skipped", reason: " " } }), [
    "grading.reason: required non-empty string",
  ]);
});

test("the grading is CI's, whatever the agent wrote", () => {
  const claimed = { ...clean(), grading: { result: "graded", score: 100 } };
  const grading = { result: "skipped", reason: "CI hasn't finished grading" } as const;
  const r = expectOk(
    buildReviewReport(JSON.stringify(claimed), { ...OPTS, fixesMade: false, grading }),
  );
  assert.deepEqual(r.grading, grading);
  assert.match(r.body, /skipped, CI hasn't finished grading/);
});

test("a skip reason that names a local path is posted without it", () => {
  const grading = { result: "skipped", reason: "no room in /Users/dev/tmp/x" } as const;
  const r = expectOk(
    buildReviewReport(JSON.stringify(clean()), { ...OPTS, fixesMade: false, grading }),
  );
  assert.ok(!r.body.includes("/Users/dev"), r.body);
  assert.match(r.body, /\*\*Test grading:\*\* skipped, its reason names a local path\n/);
});

test("the agent isn't asked for the grading, and a skipped one doesn't change the verdict", () => {
  assert.equal(JSON.parse(reviewJsonSchema).properties.grading, undefined);
  const grading = { result: "skipped", reason: "CI has no grading of this commit" } as const;
  const r = buildReviewReport(JSON.stringify(clean()), { ...OPTS, fixesMade: false, grading });
  assert.equal(expectOk(r).verdict, "good-as-is");
});
