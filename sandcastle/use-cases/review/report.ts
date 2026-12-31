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
import type { TestGrading } from "./ci-grading.ts";

export type ReviewVerdict = "good-as-is" | "fixed" | "changes-required";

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

const agentReport = shape.superRefine((r, ctx) => {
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

type AgentReport = z.infer<typeof shape>;

const CHANGES_REQUIRED_KINDS: readonly AgentReport["left"][number]["kind"][] = [
  "blocking",
  "security",
  "impact",
];

function verdictOf(r: AgentReport): ReviewVerdict {
  const requiresChanges = r.left.some((f) => CHANGES_REQUIRED_KINDS.includes(f.kind));
  if (requiresChanges || r.spec.criteria.some((k) => !k.met)) {
    return "changes-required";
  }
  return r.fixed.length > 0 ? "fixed" : "good-as-is";
}

type LocalPaths = { repoRoot: string; home: string };

export type CheckedReport =
  | { kind: "valid"; verdict: ReviewVerdict; body: string }
  | { kind: "invalid"; errors: string[] };

export const reviewJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

function fixesErrors({ fixed }: AgentReport, hasFixes: boolean): string[] {
  if (hasFixes === fixed.length > 0) return [];
  return [
    hasFixes
      ? "fixed: empty, but the agent committed fixes on the branch"
      : "fixed: lists fixes, but the agent committed nothing",
  ];
}

const where = (path: string | null): string => (path ? `\`${path}\` — ` : "");

function gradingText(grading: TestGrading, paths: LocalPaths): string {
  if (grading.result === "graded") return `graded, mutation score ${grading.score}%`;
  if (grading.result === "nothing-to-grade") return "nothing to grade";
  const reason = inline(plainLine(grading.reason));
  const shown = leakErrors(reason, paths).length > 0 ? "its reason names a local path" : reason;
  return `${grading.result === "too-big" ? "too big to grade" : "skipped"}, ${shown}`;
}

function rendered(r: AgentReport, grading: TestGrading, paths: LocalPaths): string {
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
    `**Test grading:** ${gradingText(grading, paths)}`,
    "",
    `**Verdict: ${verdictOf(r)}** — ${inline(r.verdict.reason)}`,
  ].join("\n");
}

export function checkReviewReport(
  answer: string,
  { hasFixes, grading }: { hasFixes: boolean; grading: TestGrading },
  paths: LocalPaths,
): CheckedReport {
  const parsed = parseJson(answer);
  if (parsed.error) return { kind: "invalid", errors: [parsed.error] };
  const checked = agentReport.safeParse(parsed.data);
  if (!checked.success) return { kind: "invalid", errors: zodErrors(checked.error) };
  const report = checked.data;
  const errors = [...fixesErrors(report, hasFixes), ...leakErrors(report, paths)];
  if (errors.length > 0) return { kind: "invalid", errors };
  return { kind: "valid", verdict: verdictOf(report), body: rendered(report, grading, paths) };
}
