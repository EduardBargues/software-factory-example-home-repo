// The review report: the agent returns STRUCTURED DATA (one fenced ```json block); the runner
// validates it — including against what the runner itself observed (did fix commits happen?) — and
// RENDERS the PR comment from one fixed template. Same pattern as explore-report.ts.
//
// Why: free-text review summaries leaked the agent's working narration onto the PR (grill-bot
// PR #85), and the rule "a blocking finding can never be called good-as-is" lived only in prompt
// prose. Here it is enforced in code:
//   raw stdout ──► last ```json block ──► validate (schema + consistency) ──► render ──► push/comment/ready
//                                             └─ invalid → push NOTHING, post NOTHING, PR stays draft

import { bullets, inline, isObj, makeChecker, parseLastJsonBlock } from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const REVIEW_VERDICTS = ["good-as-is", "fixed", "changes-required"] as const;
const KINDS = ["blocking", "fixed", "judgment"] as const;

export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

export type ReviewReport = {
  standards: { findings: { kind: (typeof KINDS)[number]; path?: string | null; note: string }[] };
  spec: { criteria: { criterion: string; met: boolean; evidence: string }[] };
  fixes: { path: string; note: string }[];
  risks: string[];
  verdict: { value: ReviewVerdict; reason: string };
};

export type ReviewOptions = CheckerOptions & { fixesMade?: boolean | undefined };

export type ReviewResult =
  | { ok: true; body: string; verdict: ReviewVerdict }
  | { ok: false; errors: string[] };
const MAX = { note: 300, findings: 10, criteria: 15, fixes: 10, risks: 5 };

/**
 * Validate the review object. `fixesMade` is the runner's OWN observation (fix commits exist), so the
 * report can't claim "no fixes" over real commits, or fixes that never happened.
 */
export function validateReviewReport(
  r: unknown,
  { fixesMade, ...opts }: ReviewOptions = {},
): string[] {
  if (!isObj(r)) return ["the report must be a JSON object"];
  const c = makeChecker(opts);
  c.known(r, ["standards", "spec", "fixes", "verdict", "risks"]);

  const pathOrNull = (p: string, v: unknown): void => {
    if (v !== null && v !== undefined) c.path(p, v);
  };
  c.obj("standards", r.standards, (o) =>
    c.list("standards.findings", o.findings, 0, MAX.findings, (p, f) =>
      c.obj(p, f, (x) => {
        c.oneOf(`${p}.kind`, x.kind, KINDS);
        pathOrNull(`${p}.path`, x.path);
        c.str(`${p}.note`, x.note, MAX.note);
      }),
    ),
  );
  c.obj("spec", r.spec, (o) =>
    c.list("spec.criteria", o.criteria, 1, MAX.criteria, (p, k) =>
      c.obj(p, k, (x) => {
        c.str(`${p}.criterion`, x.criterion, MAX.note);
        c.bool(`${p}.met`, x.met);
        c.str(`${p}.evidence`, x.evidence, MAX.note);
      }),
    ),
  );
  c.list("fixes", r.fixes, 0, MAX.fixes, (p, f) =>
    c.obj(p, f, (x) => {
      c.path(`${p}.path`, x.path);
      c.str(`${p}.note`, x.note, MAX.note);
    }),
  );
  c.list("risks", r.risks, 0, MAX.risks, (p, x) => c.str(p, x, MAX.note));
  c.obj("verdict", r.verdict, (o) => {
    c.oneOf("verdict.value", o.value, REVIEW_VERDICTS);
    c.str("verdict.reason", o.reason, MAX.note);
  });
  if (c.errors.length) return c.errors; // consistency checks need a well-shaped report

  // Consistency — the verdict must follow from the findings and from what actually happened.
  const report = r as ReviewReport;
  const findings = report.standards.findings;
  const blocking = findings.some((f) => f.kind === "blocking");
  const unmet = report.spec.criteria.some((k) => !k.met);
  const hasFixes = report.fixes.length > 0;
  const v = report.verdict.value;
  if ((blocking || unmet) && v !== "changes-required") {
    c.errors.push(
      `verdict.value: a blocking finding or an unmet criterion requires changes-required (got ${v})`,
    );
  }
  if (!blocking && !unmet && v === "changes-required") {
    c.errors.push("verdict.value: changes-required needs a blocking finding or an unmet criterion");
  }
  if (v === "fixed" && !hasFixes)
    c.errors.push("verdict.value: fixed requires at least one entry in fixes");
  if (v === "good-as-is" && hasFixes)
    c.errors.push("verdict.value: good-as-is contradicts a non-empty fixes list");
  if (findings.some((f) => f.kind === "fixed") && !hasFixes) {
    c.errors.push("standards.findings: a 'fixed' finding requires an entry in fixes");
  }
  if (typeof fixesMade === "boolean" && fixesMade !== hasFixes) {
    c.errors.push(
      fixesMade
        ? "fixes: empty, but the agent committed fixes on the branch"
        : "fixes: lists fixes, but the agent committed nothing",
    );
  }
  return c.errors;
}

const where = (path: string | null | undefined): string => (path ? `\`${path}\` — ` : "");

/** Render a VALID review into the one fixed PR-comment template (header/footer added by the runner). */
export function renderReviewReport(r: ReviewReport): string {
  const findings = r.standards.findings;
  return [
    "## Standards",
    findings.length
      ? findings.map((f) => `- **${f.kind}** ${where(f.path)}${inline(f.note)}`).join("\n")
      : "Clean.",
    "",
    "## Spec",
    r.spec.criteria
      .map((k) => `- ${k.met ? "✅" : "❌"} ${inline(k.criterion)} — ${inline(k.evidence)}`)
      .join("\n"),
    "",
    "## Fixes applied",
    r.fixes.length ? r.fixes.map((f) => `- \`${f.path}\` — ${inline(f.note)}`).join("\n") : "None.",
    "",
    "## Judgment calls / risks for the human",
    bullets(r.risks),
    "",
    `**Verdict: ${r.verdict.value}** — ${inline(r.verdict.reason)}`,
  ].join("\n");
}

/** Agent stdout → { ok: true, body, verdict } or { ok: false, errors }. Pure and deterministic. */
export function buildReviewReport(raw: unknown, opts: ReviewOptions = {}): ReviewResult {
  const parsed = parseLastJsonBlock(raw);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const errors = validateReviewReport(parsed.data, opts);
  if (errors.length) return { ok: false, errors };
  const report = parsed.data as ReviewReport;
  return { ok: true, body: renderReviewReport(report), verdict: report.verdict.value };
}
