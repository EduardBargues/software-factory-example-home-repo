import { z } from "zod";
import { parseJson, zodErrors } from "./report-core.ts";
import { leakErrors } from "./leaks.ts";
import { shape } from "./report-shape.ts";

const exploreReportSchema = shape.superRefine((r, ctx) => {
  if (!r.readiness.ready && r.readiness.gaps.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["readiness", "gaps"],
      message: "a not-ready ticket must name at least one gap",
    });
  }
  if (r.verdict.value === "easy-call" && !r.readiness.ready) {
    ctx.addIssue({
      code: "custom",
      path: ["verdict", "value"],
      message: "easy-call contradicts readiness.ready=false",
    });
  }
  if (r.verdict.value === "easy-call" && r.risks.length) {
    ctx.addIssue({
      code: "custom",
      path: ["verdict", "value"],
      message: "easy-call contradicts a non-empty risks list",
    });
  }
  const alreadyBuilt = r.verdict.value === "already-built";
  if (alreadyBuilt && !r.built.length) {
    ctx.addIssue({
      code: "custom",
      path: ["built"],
      message: "an already-built ticket must point to where the behaviour lives",
    });
  }
  if (r.built.length && !alreadyBuilt) {
    ctx.addIssue({
      code: "custom",
      path: ["verdict", "value"],
      message: "a ticket pointing to built behaviour is already-built",
    });
  }
  if (r.duplicates.length && r.verdict.value !== "needs-a-human") {
    ctx.addIssue({
      code: "custom",
      path: ["verdict", "value"],
      message: "a ticket with duplicates goes to needs-a-human",
    });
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
