import { z } from "zod";
import {
  inline,
  leakErrors,
  parseJson,
  plainLine,
  repoPath,
  text,
  zodErrors,
} from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";
import type { TestGrading } from "./interface.ts";

export const REVIEW_VERDICTS = ["good-as-is", "fixed", "changes-required"] as const;

export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

const shape = z
  .strictObject({
    fixed: z
      .array(
        z.strictObject({
          path: repoPath.describe("A repo-relative file, optionally with a line range."),
          note: text(
            300,
            "What you changed and committed. For a security finding, start with Security: and say what an attacker needed and what they gained. For an impact finding, start with Impact: and say what the change broke.",
          ),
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
            .enum(["blocking", "security", "impact", "judgment", "risk"])
            .describe(
              "blocking: a CODING_STANDARDS.md violation you did not fix (BLOCK). security: a security finding you did not fix (BLOCK); name what an attacker needs and what they gain. impact: something outside the diff that this change breaks and you did not fix (BLOCK); name what breaks and the evidence. judgment: a human call you left unchanged (LEAVE), never a CODING_STANDARDS.md violation, a security finding or an impact finding. risk: a remaining risk no change on this branch can remove, or a child-repo use the Impact report names without a breakage; never a security or impact finding; a missing test is never a risk (write it).",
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
          "Why; for changes-required (a blocking, security or impact finding, or an unmet criterion), name what must change.",
        ),
      })
      .describe(
        "The review outcome. You write only its reason; the runner derives it from your findings: changes-required when there is a blocking, security or impact finding or an unmet criterion, else fixed when fixed is non-empty, else good-as-is.",
      ),
  })
  .describe("The review report. The runner validates it and renders the PR comment from it.");

const testGrading = z.discriminatedUnion(
  "result",
  [
    z.strictObject({ result: z.literal("graded"), score: z.number() }),
    z.strictObject({ result: z.literal("nothing-to-grade") }),
    z.strictObject({
      result: z.literal("skipped"),
      reason: z.string().regex(/\S/, "required non-empty string"),
    }),
  ],
  { error: "required" },
);

export const reviewReportSchema = shape.extend({ grading: testGrading }).superRefine((r, ctx) => {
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

export type AgentReport = z.infer<typeof shape>;

export type ReviewReport = z.infer<typeof reviewReportSchema>;

const CHANGES_REQUIRED_KINDS: readonly AgentReport["left"][number]["kind"][] = [
  "blocking",
  "security",
  "impact",
];

export function reviewVerdictOf(r: AgentReport): ReviewVerdict {
  const requiresChanges = r.left.some((f) => CHANGES_REQUIRED_KINDS.includes(f.kind));
  if (requiresChanges || r.spec.criteria.some((k) => !k.met)) {
    return "changes-required";
  }
  return r.fixed.length > 0 ? "fixed" : "good-as-is";
}

export type ReviewOptions = CheckerOptions & {
  fixesMade?: boolean | undefined;
  grading: TestGrading | undefined;
};

export type ReviewResult =
  | { ok: true; body: string; verdict: ReviewVerdict; grading: TestGrading }
  | { ok: false; errors: string[] };

export const reviewJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

function observedFixesErrors(r: AgentReport, fixesMade: boolean | undefined): string[] {
  const hasFixes = r.fixed.length > 0;
  if (typeof fixesMade !== "boolean" || fixesMade === hasFixes) return [];
  return [
    fixesMade
      ? "fixed: empty, but the agent committed fixes on the branch"
      : "fixed: lists fixes, but the agent committed nothing",
  ];
}

const where = (path: string | null): string => (path ? `\`${path}\` — ` : "");

function gradingText(grading: TestGrading, opts: CheckerOptions): string {
  if (grading.result === "graded") return `graded, mutation score ${grading.score}%`;
  if (grading.result === "nothing-to-grade") return "nothing to grade";
  const reason = inline(plainLine(grading.reason));
  return `skipped, ${leakErrors(reason, opts).length > 0 ? "its reason names a local path" : reason}`;
}

export function renderReviewReport(r: ReviewReport, opts: CheckerOptions = {}): string {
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
    `**Test grading:** ${gradingText(r.grading, opts)}`,
    "",
    `**Verdict: ${reviewVerdictOf(r)}** — ${inline(r.verdict.reason)}`,
  ].join("\n");
}

const withGrading = (report: unknown, ciGrading: TestGrading | undefined): unknown =>
  report !== null && typeof report === "object" && !Array.isArray(report)
    ? { ...report, grading: ciGrading }
    : report;

export function buildReviewReport(
  stdout: string,
  { fixesMade, grading: ciGrading, ...opts }: ReviewOptions,
): ReviewResult {
  const parsed = parseJson(stdout);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const checked = reviewReportSchema.safeParse(withGrading(parsed.data, ciGrading));
  if (!checked.success) return { ok: false, errors: zodErrors(checked.error) };
  const { grading: checkedGrading, ...agentReport } = checked.data;
  const errors = [
    ...observedFixesErrors(checked.data, fixesMade),
    ...leakErrors(agentReport, opts),
  ];
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    body: renderReviewReport(checked.data, opts),
    verdict: reviewVerdictOf(checked.data),
    grading: checkedGrading,
  };
}
