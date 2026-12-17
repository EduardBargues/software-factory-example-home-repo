import { z } from "zod";
import { bullets, inline, leakErrors, parseJson, PATH_RE, zodErrors } from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const VERDICTS = ["easy-call", "needs-a-human", "blocked"] as const;

export type Verdict = (typeof VERDICTS)[number];

const text = (max: number, description: string) =>
  z.string().max(max).regex(/\S/, "required non-empty string").describe(description);

const LINE = "One plain line: no markdown headings, no HTML, no absolute or ~ paths.";

const shape = z
  .strictObject({
    request: text(500, `The ask in one or two sentences. ${LINE}`),
    where: z
      .array(
        z.strictObject({
          path: z
            .string()
            .regex(PATH_RE, "must be repo-relative like src/x.py or src/x.py:10-20")
            .describe(
              "A repo-relative file, optionally with a line range: src/x.py or src/x.py:10-20.",
            ),
          note: text(300, `What would change there. ${LINE}`),
        }),
      )
      .min(1)
      .max(10)
      .describe("The files and line ranges a change would most likely touch."),
    blast_radius: z
      .strictObject({
        level: z.enum(["small", "medium", "large"]),
        note: text(300, `Why. ${LINE}`),
      })
      .describe("How far a change reaches."),
    door: z
      .strictObject({
        type: z.enum(["two-way", "one-way"]),
        note: text(300, `Why. ${LINE}`),
      })
      .describe("Whether the change is reversible (two-way) or hard to reverse (one-way)."),
    size: z
      .strictObject({
        prs: z.int().min(1).max(5).describe("How many PRs the smallest sensible split needs."),
        note: text(300, `The behaviour as ONE user-facing verb; the split if prs > 1. ${LINE}`),
      })
      .describe("How big the change is."),
    readiness: z
      .strictObject({
        ready: z.boolean().describe("Whether the ticket is well-formed enough to implement."),
        gaps: z
          .array(text(300, `One thing the ticket is missing. ${LINE}`))
          .max(5)
          .describe("What is missing. Required (at least one) when ready is false."),
      })
      .describe("Whether the ticket meets the ticket-quality standard."),
    risks: z
      .array(text(300, `One thing a human should resolve first. ${LINE}`))
      .max(5)
      .describe("Risks and open questions; the proposed split when the change is too big."),
    verdict: z
      .strictObject({
        value: z.enum(VERDICTS).describe("easy-call requires readiness.ready true."),
        reason: text(300, `Why; for blocked, what is needed. ${LINE}`),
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
});

export type ExploreReport = z.infer<typeof exploreReportSchema>;

export type ExploreResult =
  | { ok: true; comment: string; verdict: Verdict }
  | { ok: false; errors: string[] };

export const exploreJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

export function renderReport(r: ExploreReport): string {
  return [
    "## Request",
    inline(r.request),
    "",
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
  return { ok: true, comment: renderReport(checked.data), verdict: checked.data.verdict.value };
}
