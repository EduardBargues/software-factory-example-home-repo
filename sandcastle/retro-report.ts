import { z } from "zod";
import { inline, leakErrors, parseJson, text, zodErrors } from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const RETRO_LAYERS = [
  "ticket-writing",
  "ticket-quality",
  "automated-check",
  "coding-standard",
  "task-skill",
  "steering",
  "tooling",
] as const;

const IMPACT = { low: 1, medium: 2, high: 3 } as const;
const EFFORT = { S: 1, M: 2, L: 3 } as const;

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const proposalShape = z.strictObject({
  title: text(120, "The proposal as a ticket title."),
  layer: z
    .enum(RETRO_LAYERS)
    .describe(
      "The cheapest brake that would have caught the problem. ticket-writing: grilling, to-spec, to-tickets. ticket-quality: ticket-quality.md and the explore gate. automated-check: a lint, hook, test or CI job. coding-standard: CODING_STANDARDS.md, enforced by review. task-skill: a task skill or task prompt. steering: CLAUDE.md and navigation pointers. tooling: the runner, staged inputs, tool economy, information access.",
    ),
  repo: z
    .string()
    .regex(REPO_RE, "must be owner/name")
    .describe("The repo the change lands in, as owner/name."),
  problem: text(300, "What went wrong or cost too much."),
  evidence: z
    .array(
      z.strictObject({
        cites: text(
          300,
          "The run (task and run id or artifact) or the ticket event (body edit, label, comment, explore verdict, escalation) it cites.",
        ),
        happened: text(300, "What happened in it."),
      }),
    )
    .min(1)
    .max(5)
    .describe("Where the problem shows in the cycle."),
  change: text(300, "The change to make."),
  impact: z
    .strictObject({
      level: z.enum(["low", "medium", "high"]),
      reason: text(300, "The priced saving and the trade-off."),
    })
    .describe("What the change is worth."),
  effort: z
    .strictObject({
      size: z.enum(["S", "M", "L"]),
      reason: text(300, "Why this size."),
    })
    .describe("What the change costs to build."),
  worth_a_ticket: z
    .boolean()
    .describe("Whether the priced saving clearly outweighs the trade-off."),
});

const shape = z
  .strictObject({
    summary: text(500, "The cycle and what the retro found, in one or two sentences."),
    proposals: z
      .array(proposalShape)
      .describe(
        "Every candidate improvement; none is left out, however small, hard or low-value. Empty when the cycle shows nothing to improve. The runner ranks them.",
      ),
  })
  .describe("The retro report. The runner validates it, ranks the proposals and renders them.");

export const retroReportSchema = shape;

export type RetroReport = z.infer<typeof shape>;
export type RetroProposal = z.infer<typeof proposalShape>;

export type RetroResult =
  | { ok: true; body: string; proposals: RetroProposal[] }
  | { ok: false; errors: string[] };

export const retroJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

const value = (p: RetroProposal): number => IMPACT[p.impact.level] / EFFORT[p.effort.size];

export function rankProposals(proposals: readonly RetroProposal[]): RetroProposal[] {
  return [...proposals].sort(
    (a, b) =>
      Number(b.worth_a_ticket) - Number(a.worth_a_ticket) ||
      value(b) - value(a) ||
      IMPACT[b.impact.level] - IMPACT[a.impact.level],
  );
}

function renderProposal(p: RetroProposal): string {
  return [
    `### ${inline(p.title)}`,
    `**Impact: ${p.impact.level}** — ${inline(p.impact.reason)} · **Effort: ${p.effort.size}** — ${inline(p.effort.reason)}`,
    "",
    `- **Layer:** ${p.layer}`,
    `- **Repo:** ${p.repo}`,
    `- **Problem:** ${inline(p.problem)}`,
    "- **Evidence:**",
    ...p.evidence.map((e) => `  - ${inline(e.cites)}: ${inline(e.happened)}`),
    `- **Change:** ${inline(p.change)}`,
  ].join("\n");
}

const section = (heading: string, ps: readonly RetroProposal[]): string[] => [
  "",
  `## ${heading}`,
  ...(ps.length ? ps.flatMap((p) => ["", renderProposal(p)]) : ["None."]),
];

export function renderRetroReport(r: RetroReport): string {
  const ranked = rankProposals(r.proposals);
  const skipped = ranked.filter((p) => !p.worth_a_ticket);
  return [
    inline(r.summary),
    ...section(
      "Proposals",
      ranked.filter((p) => p.worth_a_ticket),
    ),
    ...(skipped.length ? section("Not worth a ticket", skipped) : []),
  ].join("\n");
}

export function buildRetroReport(stdout: string, opts: CheckerOptions = {}): RetroResult {
  const parsed = parseJson(stdout);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const checked = retroReportSchema.safeParse(parsed.data);
  if (!checked.success) return { ok: false, errors: zodErrors(checked.error) };
  const errors = leakErrors(checked.data, opts);
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    body: renderRetroReport(checked.data),
    proposals: rankProposals(checked.data.proposals),
  };
}
