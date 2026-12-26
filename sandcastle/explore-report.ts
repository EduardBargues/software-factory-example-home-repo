import { z } from "zod";
import {
  bullets,
  inline,
  leakErrors,
  OWNER_REPO,
  parseJson,
  repoPath,
  text,
  zodErrors,
} from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const VERDICTS = ["easy-call", "needs-a-human", "blocked"] as const;

const TICKET_RE = new RegExp(String.raw`^(?:${OWNER_REPO})?#\d+$`);

export type Verdict = (typeof VERDICTS)[number];

const shape = z
  .strictObject({
    request: text(500, "The ask in one or two sentences."),
    where: z
      .array(
        z.strictObject({
          path: repoPath.describe(
            "A repo-relative file, optionally with a line range: src/x.py or src/x.py:10-20.",
          ),
          note: text(300, "What would change there."),
        }),
      )
      .min(1)
      .max(10)
      .describe("The files and line ranges a change would most likely touch."),
    blast_radius: z
      .strictObject({
        level: z.enum(["small", "medium", "large"]),
        note: text(300, "Why."),
      })
      .describe("How far a change reaches."),
    door: z
      .strictObject({
        type: z.enum(["two-way", "one-way"]),
        note: text(300, "Why."),
      })
      .describe("Whether the change is reversible (two-way) or hard to reverse (one-way)."),
    size: z
      .strictObject({
        prs: z.int().min(1).max(5).describe("How many PRs the smallest sensible split needs."),
        note: text(300, "The behaviour as ONE user-facing verb; the split if prs > 1."),
      })
      .describe("How big the change is."),
    readiness: z
      .strictObject({
        ready: z.boolean().describe("Whether the ticket is well-formed enough to implement."),
        gaps: z
          .array(text(300, "One thing the ticket is missing."))
          .max(5)
          .describe("What is missing. Required (at least one) when ready is false."),
      })
      .describe("Whether the ticket meets the ticket-quality standard."),
    risks: z
      .array(text(300, "One thing a human must settle before implement."))
      .max(5)
      .describe(
        "What a human must settle before implement; the proposed split when the change is too big. Non-empty rules out easy-call.",
      ),
    duplicates: z
      .array(
        z.strictObject({
          ticket: z
            .string()
            .regex(TICKET_RE, "must be an issue reference like #12 or owner/repo#12")
            .describe("The original ticket: #12, or owner/repo#12 in another repo."),
          reason: text(300, "Why this ticket matches it."),
        }),
      )
      .max(5)
      .describe(
        "Tickets this one likely duplicates; empty when none. Non-empty routes to needs-a-human.",
      ),
    verdict: z
      .strictObject({
        value: z
          .enum(VERDICTS)
          .describe("easy-call requires readiness.ready true and empty risks."),
        reason: text(300, "Why; for blocked, what is needed."),
      })
      .describe("The explore classification of the ticket."),
  })
  .describe("The explore report. The runner validates it and renders the issue comment from it.");

export const exploreReportSchema = shape.superRefine((r, ctx) => {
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
  if (r.duplicates.length && r.verdict.value !== "needs-a-human") {
    ctx.addIssue({
      code: "custom",
      path: ["verdict", "value"],
      message: "a ticket with duplicates goes to needs-a-human",
    });
  }
});

export type ExploreReport = z.infer<typeof exploreReportSchema>;

export type ExploreResult =
  | { ok: true; report: ExploreReport; comment: string; verdict: Verdict }
  | { ok: false; errors: string[] };

const verdictIs = (rule: Record<string, unknown>) => ({
  properties: { verdict: { properties: { value: rule } } },
});

const CONDITIONAL = ["if", "then", "else"] as const;

const ifThen = (...parts: unknown[]): Record<string, unknown> =>
  Object.fromEntries(parts.map((part, i) => [CONDITIONAL[i], part]));

export const exploreJsonSchema = JSON.stringify({
  ...shape.toJSONSchema({ target: "draft-07" }),
  ...ifThen(
    { properties: { duplicates: { minItems: 1 } }, required: ["duplicates"] },
    verdictIs({ const: "needs-a-human" }),
    ifThen(
      {
        properties: { readiness: { properties: { ready: { const: false } }, required: ["ready"] } },
        required: ["readiness"],
      },
      verdictIs({ not: { const: "easy-call" } }),
      ifThen(
        { properties: { risks: { minItems: 1 } }, required: ["risks"] },
        verdictIs({ not: { const: "easy-call" } }),
      ),
    ),
  ),
});

export function renderReport(r: ExploreReport): string {
  return [
    "## Request",
    inline(r.request),
    "",
    ...(r.duplicates.length
      ? [
          "## Possible duplicates",
          r.duplicates.map((d) => `- ${d.ticket} — ${inline(d.reason)}`).join("\n"),
          "",
        ]
      : []),
    "## Where",
    r.where.map((w) => `- \`${w.path}\` — ${inline(w.note)}`).join("\n"),
    "",
    "## Blast radius",
    `**${r.blast_radius.level}** — ${inline(r.blast_radius.note)}`,
    "",
    "## Door",
    `**${r.door.type}** — ${inline(r.door.note)}`,
    "",
    "## Size",
    `**${r.size.prs} PR${r.size.prs === 1 ? "" : "s"}** — ${inline(r.size.note)}`,
    "",
    "## Readiness",
    r.readiness.ready ? "**Ready**" : "**Not ready**",
    ...(r.readiness.gaps.length ? [bullets(r.readiness.gaps)] : []),
    "",
    "## Risks / open questions",
    bullets(r.risks),
    "",
    `VERDICT: ${r.verdict.value} — ${inline(r.verdict.reason)}`,
  ].join("\n");
}

export function buildExploreReport(stdout: string, opts: CheckerOptions = {}): ExploreResult {
  const parsed = parseJson(stdout);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const checked = exploreReportSchema.safeParse(parsed.data);
  if (!checked.success) return { ok: false, errors: zodErrors(checked.error) };
  const leaks = leakErrors(checked.data, opts);
  if (leaks.length) return { ok: false, errors: leaks };
  const report = checked.data;
  return { ok: true, report, comment: renderReport(report), verdict: report.verdict.value };
}
