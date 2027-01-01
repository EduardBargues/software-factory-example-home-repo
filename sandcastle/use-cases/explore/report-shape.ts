import { z } from "zod";
import { OWNER_REPO, repoPath, text } from "./report-core.ts";

const VERDICTS = ["easy-call", "needs-a-human", "blocked", "already-built"] as const;

const TICKET_RE = new RegExp(String.raw`^(?:${OWNER_REPO})?#\d+$`);

export type Verdict = (typeof VERDICTS)[number];

export const shape = z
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
        note: text(
          300,
          "Why; each one-way door and whether the ticket records its design as approved.",
        ),
      })
      .describe("Whether the change is reversible (two-way) or hard to reverse (one-way)."),
    size: z
      .strictObject({
        prs: z
          .int()
          .min(1)
          .describe(
            "How many PRs the ticket needs: more than one only when one would exceed the grading budget, counted in mutants, or a part needs a human's review.",
          ),
        note: text(
          300,
          "The behaviour as ONE user-facing verb; the planned PRs in order if prs > 1.",
        ),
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
      .describe("What a human must settle before implement. Non-empty rules out easy-call."),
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
    built: z
      .array(
        z.strictObject({
          path: repoPath.describe("Where the behaviour lives: src/x.py or src/x.py:10-20."),
          note: text(300, "What it already does there."),
        }),
      )
      .max(5)
      .describe(
        "Where the ticket's behaviour already exists; empty when it doesn't. Non-empty exactly when the verdict is already-built.",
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

const verdictIs = (rule: Record<string, unknown>) => ({
  properties: { verdict: { properties: { value: rule } } },
});

const CONDITIONAL = ["if", "then", "else"] as const;

const ifThen = (...parts: unknown[]): Record<string, unknown> =>
  Object.fromEntries(parts.map((part, i) => [CONDITIONAL[i], part]));

const some = (field: string) => ({
  properties: { [field]: { minItems: 1 } },
  required: [field],
});

export const exploreJsonSchema = JSON.stringify({
  ...shape.toJSONSchema({ target: "draft-07" }),
  ...ifThen(some("built"), verdictIs({ const: "already-built" }), {
    ...verdictIs({ not: { const: "already-built" } }),
    ...ifThen(
      some("duplicates"),
      verdictIs({ const: "needs-a-human" }),
      ifThen(
        {
          properties: {
            readiness: {
              properties: { ready: { const: false } },
              required: ["ready"],
            },
          },
          required: ["readiness"],
        },
        verdictIs({ not: { const: "easy-call" } }),
        ifThen(some("risks"), verdictIs({ not: { const: "easy-call" } })),
      ),
    ),
  }),
});
