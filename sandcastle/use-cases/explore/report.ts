import { z } from "zod";
import { parseJson, zodErrors } from "./report-core.ts";
import { leakErrors } from "./leaks.ts";
import { shape } from "./report-shape.ts";

const exploreReportSchema = shape.superRefine((r, ctx) => {
  const alreadyBuilt = r.verdict.value === "already-built";
  const easyCall = r.verdict.value === "easy-call";
  const broken: [boolean, string[], string][] = [
    [
      !r.readiness.ready && r.readiness.gaps.length === 0,
      ["readiness", "gaps"],
      "a not-ready ticket must name at least one gap",
    ],
    [
      easyCall && !r.readiness.ready,
      ["verdict", "value"],
      "easy-call contradicts readiness.ready=false",
    ],
    [
      easyCall && r.risks.length > 0,
      ["verdict", "value"],
      "easy-call contradicts a non-empty risks list",
    ],
    [
      alreadyBuilt && !r.built.length,
      ["built"],
      "an already-built ticket must point to where the behaviour lives",
    ],
    [
      r.built.length > 0 && !alreadyBuilt,
      ["verdict", "value"],
      "a ticket pointing to built behaviour is already-built",
    ],
    [
      r.duplicates.length > 0 && r.verdict.value !== "needs-a-human",
      ["verdict", "value"],
      "a ticket with duplicates goes to needs-a-human",
    ],
  ];
  for (const [when, path, message] of broken) {
    // Stryker disable next-line StringLiteral: zodErrors reads only an issue's path and message
    if (when) ctx.addIssue({ code: "custom", path, message });
  }
});

export type ExploreReport = z.infer<typeof exploreReportSchema>;

export type CheckedExploreReport =
  | { kind: "valid"; report: ExploreReport }
  | { kind: "invalid"; errors: string[] };

export function checkExploreReport(
  output: string,
  { checkout, home }: { checkout: string; home: string },
): CheckedExploreReport {
  const parsed = parseJson(output);
  if (parsed.error) return { kind: "invalid", errors: [parsed.error] };
  const { data: report, error } = exploreReportSchema.safeParse(parsed.data);
  if (error) return { kind: "invalid", errors: zodErrors(error) };
  const errors = leakErrors(report, { repoRoot: checkout, home, slackLinks: true });
  return errors.length ? { kind: "invalid", errors } : { kind: "valid", report };
}
