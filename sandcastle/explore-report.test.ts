import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildExploreReport, exploreJsonSchema, renderReport } from "./explore-report.ts";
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
  duplicates: [],
  verdict: { value: "easy-call", reason: "well-scoped, one small PR, low risk" },
});
function expectOk(r: ExploreResult): Extract<ExploreResult, { ok: true }> {
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  return r;
}

const errorsOf = (o: unknown): string[] => {
  const r = buildExploreReport(JSON.stringify(o), OPTS);
  return r.ok ? [] : r.errors;
};
const hasError = (errs: string[], prefix: string): boolean =>
  errs.some((e) => e.startsWith(prefix));

test("a valid report on stdout renders the comment and returns the verdict", () => {
  const r = expectOk(buildExploreReport(JSON.stringify(valid()), OPTS));
  assert.equal(r.verdict, "easy-call");
  assert.match(r.comment, /^## Request\n/);
  assert.match(r.comment, /\nVERDICT: easy-call — well-scoped, one small PR, low risk$/);
});

test("the CLI gets a JSON Schema derived from the same schema, with field meanings", () => {
  const s = JSON.parse(exploreJsonSchema);
  assert.equal(s.additionalProperties, false);
  assert.deepEqual(s.properties.verdict.properties.value.enum, [
    "easy-call",
    "needs-a-human",
    "blocked",
  ]);
  assert.equal(s.properties.where.maxItems, 10);
  assert.match(s.properties.size.properties.note.description, /ONE user-facing verb/);
});

test("the JSON Schema carries the verdict rules, so the CLI enforces them in-session", () => {
  const s = JSON.parse(exploreJsonSchema);
  assert.equal(s.allOf, undefined);
  assert.deepEqual(s.then, {
    properties: { verdict: { properties: { value: { const: "needs-a-human" } } } },
  });
  const notEasyCall = {
    properties: { verdict: { properties: { value: { not: { const: "easy-call" } } } } },
  };
  assert.deepEqual(s.else.then, notEasyCall);
  assert.deepEqual(s.else.else.if, {
    properties: { risks: { minItems: 1 } },
    required: ["risks"],
  });
  assert.deepEqual(s.else.else.then, notEasyCall);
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

test("stdout that is not exactly JSON fails closed", () => {
  for (const raw of [
    "",
    "## Request\nVERDICT: easy-call",
    "```json\n" + JSON.stringify(valid()) + "\n```",
  ]) {
    const r = buildExploreReport(raw, OPTS);
    assert.ok(!r.ok && r.errors.length === 1 && /not valid JSON/.test(r.errors[0] ?? ""), raw);
  }
});

test("shape violations fail closed: missing fields, bad enums, unknown fields", () => {
  const r: Record<string, unknown> = {
    ...valid(),
    extra: 1,
    door: { type: "revolving", note: "x" },
  };
  delete r.request;
  const errs = errorsOf(r);
  assert.ok(hasError(errs, "request:"), JSON.stringify(errs));
  assert.ok(hasError(errs, "door.type:"), JSON.stringify(errs));
  assert.ok(
    errs.some((e) => e.includes("extra")),
    JSON.stringify(errs),
  );
  assert.ok(
    hasError(errorsOf({ ...valid(), verdict: { value: "maybe", reason: "x" } }), "verdict.value:"),
  );
  assert.ok(
    hasError(errorsOf({ ...valid(), request: "   " }), "request: required non-empty string"),
  );
  assert.ok(hasError(errorsOf({ ...valid(), size: { prs: 1.5, note: "x" } }), "size.prs:"));
});

test("non-repo-relative 'where' paths fail the schema", () => {
  const r = valid();
  r.where[0]!.path = "/Users/dev/code/child-repo/src/a.py";
  r.where[1]!.path = "../outside.py";
  const errs = errorsOf(r);
  assert.ok(errs.includes("where[0].path: must be repo-relative like src/x.py or src/x.py:10-20"));
  assert.ok(errs.includes("where[1].path: must be repo-relative like src/x.py or src/x.py:10-20"));
});

test("caps keep it a short report: long text and too many items are rejected", () => {
  const big = valid();
  big.request = "x".repeat(501);
  big.risks = Array(6).fill("r");
  const errs = errorsOf(big);
  assert.ok(hasError(errs, "request:"), JSON.stringify(errs));
  assert.ok(hasError(errs, "risks:"), JSON.stringify(errs));
});

test("cross-field rule: easy-call can't be not-ready", () => {
  const r = valid();
  r.readiness = { ready: false, gaps: ["no acceptance criteria"] };
  assert.deepEqual(errorsOf(r), ["verdict.value: easy-call contradicts readiness.ready=false"]);
});

test("cross-field rule: a not-ready ticket names at least one gap", () => {
  const r = valid();
  r.readiness = { ready: false, gaps: [] };
  r.verdict = { value: "needs-a-human", reason: "underspecified" };
  assert.deepEqual(errorsOf(r), ["readiness.gaps: a not-ready ticket must name at least one gap"]);
});

test("leak pass fails closed on local paths, the repo root, the home dir and HTML in any string", () => {
  const r = valid();
  r.risks = [
    "see /Users/dev/code/child-repo/.sandcastle/worktrees/b/src/a.py",
    "<details>hidden</details>",
  ];
  r.verdict = { value: "needs-a-human", reason: "risks to settle" };
  r.request = "edit ~/notes first";
  r.where[0]!.note = "mirror what /opt/x/child-repo does";
  assert.deepEqual(errorsOf(r), [
    "request: contains a local/absolute path",
    "risks[0]: contains a local/absolute path",
    "risks[1]: HTML/tags are not allowed",
  ]);
  const root = valid();
  root.verdict.reason = "ok per /Users/dev/code/child-repo layout";
  assert.deepEqual(errorsOf(root), ["verdict.reason: contains a local/absolute path"]);
});

test("rendering neutralises structure-breaking input: newlines collapsed, @mentions can't notify", () => {
  const r = valid();
  r.request = "line one\n## Injected heading\nping @someone";
  r.risks = ["needs @team-x to decide"];
  const out = renderReport(r);
  assert.ok(!out.includes("\n## Injected"), "a newline in a field must not create a heading");
  assert.ok(out.includes("@\u200bsomeone") && out.includes("@\u200bteam-x"));
});

test("not-ready reports render their gaps and risks as bullets", () => {
  const r = valid();
  r.readiness = { ready: false, gaps: ["no acceptance criteria"] };
  r.risks = ["scope unclear"];
  r.verdict = { value: "needs-a-human", reason: "underspecified" };
  const out = expectOk(buildExploreReport(JSON.stringify(r), OPTS));
  assert.ok(out.comment.includes("## Readiness\n**Not ready**\n- no acceptance criteria"));
  assert.ok(out.comment.includes("## Risks / open questions\n- scope unclear"));
  assert.equal(out.verdict, "needs-a-human");
});

const duplicated = (): ExploreReport => ({
  ...valid(),
  duplicates: [
    { ticket: "#12", reason: "same double-poll symptom from a repo listed twice" },
    { ticket: "acme/other-repo#7", reason: "same root cause in the shared poller" },
  ],
  verdict: { value: "needs-a-human", reason: "likely a duplicate of #12" },
});

test("a report with duplicates renders each original ticket, linked, with why it matches", () => {
  const out = expectOk(buildExploreReport(JSON.stringify(duplicated()), OPTS));
  assert.equal(out.verdict, "needs-a-human");
  assert.ok(
    out.comment.includes(
      [
        "## Possible duplicates",
        "- #12 — same double-poll symptom from a repo listed twice",
        "- acme/other-repo#7 — same root cause in the shared poller",
        "",
        "## Where",
      ].join("\n"),
    ),
    out.comment,
  );
});

test("cross-field rule: a report naming duplicates must route to needs-a-human", () => {
  for (const value of ["easy-call", "blocked"] as const) {
    const r = duplicated();
    r.verdict = { value, reason: "x" };
    assert.deepEqual(errorsOf(r), [
      "verdict.value: a ticket with duplicates goes to needs-a-human",
    ]);
  }
});

test("an empty duplicates list renders nothing extra", () => {
  assert.ok(!renderReport(valid()).includes("## Possible duplicates"));
});

test("a duplicate's ticket must be an issue reference GitHub links", () => {
  const r = duplicated();
  r.duplicates[0]!.ticket = "https://example.com/12";
  r.duplicates[1]!.ticket = "12";
  const errs = errorsOf(r);
  assert.ok(hasError(errs, "duplicates[0].ticket:"), JSON.stringify(errs));
  assert.ok(hasError(errs, "duplicates[1].ticket:"), JSON.stringify(errs));
});

test("the CLI hands an easy-call to implement, unless it touches a protected path", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "explore-report-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const cli = fileURLToPath(new URL("explore-report-cli.ts", import.meta.url));
  const [reportFile, noteFile] = [join(dir, "report.json"), join(dir, "note.md")];
  const handOff = (report: ExploreReport) => {
    writeFileSync(reportFile, JSON.stringify(report));
    const label = execFileSync(process.execPath, [cli, "hand-off", reportFile, noteFile], {
      stdio: "pipe",
    });
    return { label: label.toString().trim(), note: readFileSync(noteFile, "utf8") };
  };

  const clear = handOff(valid());
  assert.equal(clear.label, "agent:implement");
  assert.match(clear.note, /implement starts on its own/);

  const guarded = handOff({
    ...valid(),
    where: [{ path: ".github/workflows/ci.yml", note: "x" }],
  });
  assert.equal(guarded.label, "");
  assert.match(guarded.note, /a human has to build this.*`\.github\/workflows\/ci\.yml`/);

  assert.throws(
    () => handOff({ ...valid(), risks: ["pick a store"] }),
    /easy-call contradicts a non-empty risks list/,
  );

  for (const value of ["needs-a-human", "blocked"] as const) {
    assert.deepEqual(handOff({ ...valid(), verdict: { value, reason: "x" } }), {
      label: "",
      note: "",
    });
  }
});
