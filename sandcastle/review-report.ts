import { z } from "zod";
import {
  bullets,
  inline,
  leakErrors,
  parseJson,
  repoPath,
  text,
  zodErrors,
} from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const REVIEW_VERDICTS = ["good-as-is", "fixed", "changes-required"] as const;

export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

const shape = z
  .strictObject({
    standards: z
      .strictObject({
        findings: z
          .array(
            z.strictObject({
              kind: z
                .enum(["blocking", "fixed", "judgment"])
                .describe(
                  "fixed: a fix you committed (A). blocking: a structural violation you will not fix (B). judgment: a human call you left unchanged (C).",
                ),
              path: repoPath
                .nullable()
                .describe(
                  "A repo-relative file, optionally with a line range; null for a cross-cutting note.",
                ),
              note: text(300, "The finding."),
            }),
          )
          .max(10)
          .describe("One entry per standards finding; empty when the diff is clean."),
      })
      .describe("The STANDARDS axis."),
    spec: z
      .strictObject({
        criteria: z
          .array(
            z.strictObject({
              criterion: text(300, "An acceptance criterion from the spec."),
              met: z.boolean().describe("Whether the diff satisfies it."),
              evidence: text(300, "How the diff meets it, or what is missing."),
            }),
          )
          .min(1)
          .max(15)
          .describe("One entry per acceptance criterion in the spec."),
      })
      .describe("The SPEC axis."),
    fixes: z
      .array(
        z.strictObject({
          path: repoPath.describe("A repo-relative file, optionally with a line range."),
          note: text(300, "What you changed and committed."),
        }),
      )
      .max(10)
      .describe(
        "Every fix you committed on this branch; empty if you committed nothing. The runner checks it against the branch.",
      ),
    risks: z
      .array(text(300, "One judgment call or risk for the human."))
      .max(5)
      .describe("Remaining judgment calls and risks for the human."),
    verdict: z
      .strictObject({
        value: z
          .enum(REVIEW_VERDICTS)
          .describe(
            "changes-required: there is a blocking finding or an unmet criterion (and only then). fixed: neither, and fixes is non-empty. good-as-is: neither, and fixes is empty.",
          ),
        reason: text(300, "Why; for changes-required, name what must change."),
      })
      .describe("The review outcome."),
  })
  .describe("The review report. The runner validates it and renders the PR comment from it.");

export const reviewReportSchema = shape.superRefine((r, ctx) => {
  const fail = (path: (string | number)[], message: string): void =>
    ctx.addIssue({ code: "custom", path, message });
  const blocking = r.standards.findings.some((f) => f.kind === "blocking");
  const unmet = r.spec.criteria.some((k) => !k.met);
  const hasFixes = r.fixes.length > 0;
  const v = r.verdict.value;
  if ((blocking || unmet) && v !== "changes-required") {
    fail(
      ["verdict", "value"],
      `a blocking finding or an unmet criterion requires changes-required (got ${v})`,
    );
  }
  if (!blocking && !unmet && v === "changes-required") {
    fail(["verdict", "value"], "changes-required needs a blocking finding or an unmet criterion");
  }
  if (v === "fixed" && !hasFixes) {
    fail(["verdict", "value"], "fixed requires at least one entry in fixes");
  }
  if (v === "good-as-is" && hasFixes) {
    fail(["verdict", "value"], "good-as-is contradicts a non-empty fixes list");
  }
  if (r.standards.findings.some((f) => f.kind === "fixed") && !hasFixes) {
    fail(["standards", "findings"], "a 'fixed' finding requires an entry in fixes");
  }
});

export type ReviewReport = z.infer<typeof reviewReportSchema>;

export type ReviewOptions = CheckerOptions & { fixesMade?: boolean | undefined };

export type ReviewResult =
  | { ok: true; body: string; verdict: ReviewVerdict }
  | { ok: false; errors: string[] };

export const reviewJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

function observedFixesErrors(r: ReviewReport, fixesMade: boolean | undefined): string[] {
  const hasFixes = r.fixes.length > 0;
  if (typeof fixesMade !== "boolean" || fixesMade === hasFixes) return [];
  return [
    fixesMade
      ? "fixes: empty, but the agent committed fixes on the branch"
      : "fixes: lists fixes, but the agent committed nothing",
  ];
}

const where = (path: string | null): string => (path ? `\`${path}\` — ` : "");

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

export function buildReviewReport(
  stdout: string,
  { fixesMade, ...opts }: ReviewOptions = {},
): ReviewResult {
  const parsed = parseJson(stdout);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const checked = reviewReportSchema.safeParse(parsed.data);
  if (!checked.success) return { ok: false, errors: zodErrors(checked.error) };
  const errors = [
    ...observedFixesErrors(checked.data, fixesMade),
    ...leakErrors(checked.data, opts),
  ];
  if (errors.length) return { ok: false, errors };
  return { ok: true, body: renderReviewReport(checked.data), verdict: checked.data.verdict.value };
}
