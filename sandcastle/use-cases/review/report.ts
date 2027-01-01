import { z } from "zod";
import { leakErrors } from "./leaks.ts";
import { inline, parseJson, plainLine, zodErrors } from "./report-core.ts";
import { agentReport, shape } from "./report-shape.ts";
import type { TestGrading } from "./ci-grading.ts";

export type ReviewVerdict = "good-as-is" | "fixed" | "changes-required";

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
