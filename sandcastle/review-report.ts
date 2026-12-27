import { z } from "zod";
import { inline, leakErrors, parseJson, repoPath, text, zodErrors } from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const REVIEW_VERDICTS = ["good-as-is", "fixed", "changes-required"] as const;

export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

const shape = z
  .strictObject({
    fixed: z
      .array(
        z.strictObject({
          path: repoPath.describe("A repo-relative file, optionally with a line range."),
          note: text(300, "What you changed and committed."),
        }),
      )
      .max(10)
      .describe(
        "Every fix you committed on this branch (FIX); empty if you committed nothing. The runner checks it against the branch. List each finding here or in left, never both.",
      ),
    left: z
      .array(
        z.strictObject({
          kind: z
            .enum(["blocking", "judgment", "risk"])
            .describe(
              "blocking: a CODING_STANDARDS.md violation you did not fix (BLOCK). judgment: a human call you left unchanged (LEAVE), never a CODING_STANDARDS.md violation. risk: a remaining risk no change on this branch can remove; a missing test is never a risk (write it).",
            ),
          path: repoPath
            .nullable()
            .describe(
              "A repo-relative file, optionally with a line range; null for a cross-cutting note.",
            ),
          note: text(300, "The finding."),
        }),
      )
      .max(15)
      .describe("Everything you left for a human; empty when nothing is left."),
    spec: z
      .strictObject({
        criteria: z
          .array(
            z.strictObject({
              criterion: text(300, "An acceptance criterion from the spec."),
              met: z.boolean().describe("Whether the diff satisfies it."),
              evidence: text(
                300,
                "How the diff meets it and the test that would fail if it broke, or what is missing. When no test can cover it, say so and name the other evidence.",
              ),
            }),
          )
          .min(1)
          .max(15)
          .describe("One entry per acceptance criterion in the spec."),
      })
      .describe("The SPEC axis."),
    verdict: z
      .strictObject({
        reason: text(
          300,
          "Why; for changes-required (a blocking finding or an unmet criterion), name what must change.",
        ),
      })
      .describe(
        "The review outcome. You write only its reason; the runner derives it from your findings: changes-required when there is a blocking finding or an unmet criterion, else fixed when fixed is non-empty, else good-as-is.",
      ),
  })
  .describe("The review report. The runner validates it and renders the PR comment from it.");

export const reviewReportSchema = shape.superRefine((r, ctx) => {
  r.left.forEach((l, i) => {
    const j = r.fixed.findIndex((f) => f.path === l.path && f.note === l.note);
    if (j >= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["left", i],
        message: `repeats fixed[${j}]; list a finding once`,
      });
    }
  });
});

export type ReviewReport = z.infer<typeof reviewReportSchema>;

export function reviewVerdictOf(r: ReviewReport): ReviewVerdict {
  if (r.left.some((f) => f.kind === "blocking") || r.spec.criteria.some((k) => !k.met)) {
    return "changes-required";
  }
  return r.fixed.length > 0 ? "fixed" : "good-as-is";
}

export type ReviewOptions = CheckerOptions & { fixesMade?: boolean | undefined };

export type ReviewResult =
  | { ok: true; body: string; verdict: ReviewVerdict }
  | { ok: false; errors: string[] };

export const reviewJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

function observedFixesErrors(r: ReviewReport, fixesMade: boolean | undefined): string[] {
  const hasFixes = r.fixed.length > 0;
  if (typeof fixesMade !== "boolean" || fixesMade === hasFixes) return [];
  return [
    fixesMade
      ? "fixed: empty, but the agent committed fixes on the branch"
      : "fixed: lists fixes, but the agent committed nothing",
  ];
}

const where = (path: string | null): string => (path ? `\`${path}\` — ` : "");

export function renderReviewReport(r: ReviewReport): string {
  return [
    "## Fixed",
    r.fixed.length
      ? r.fixed.map((f) => `- \`${f.path}\` — ${inline(f.note)}`).join("\n")
      : "Nothing.",
    "",
    "## Left for a human",
    r.left.length
      ? r.left.map((f) => `- **${f.kind}** ${where(f.path)}${inline(f.note)}`).join("\n")
      : "Nothing.",
    "",
    "## Spec",
    r.spec.criteria
      .map((k) => `- ${k.met ? "✅" : "❌"} ${inline(k.criterion)} — ${inline(k.evidence)}`)
      .join("\n"),
    "",
    `**Verdict: ${reviewVerdictOf(r)}** — ${inline(r.verdict.reason)}`,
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
  return {
    ok: true,
    body: renderReviewReport(checked.data),
    verdict: reviewVerdictOf(checked.data),
  };
}
