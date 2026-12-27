import { z } from "zod";
import {
  OWNER_REPO,
  codeList,
  inline,
  leakErrors,
  parseJson,
  repoPath,
  text,
  zodErrors,
} from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

const RETRO_LAYERS = [
  "ticket-writing",
  "ticket-quality",
  "automated-check",
  "coding-standard",
  "task-skill",
  "steering",
  "tooling",
] as const;

const IMPACT_LEVELS = ["low", "medium", "high"] as const;
const EFFORT_SIZES = ["S", "M", "L"] as const;

const FACTORY_ASPECTS = [
  "autonomy",
  "quality",
  "reliability",
  "speed",
  "cost",
  "security",
  "legibility",
] as const;

const REPO_RE = new RegExp(`^${OWNER_REPO}$`);

const proposalShape = z.strictObject({
  title: text(120, "The proposal as a ticket title."),
  layer: z
    .enum(RETRO_LAYERS)
    .describe(
      "The cheapest layer where a change would have caught the problem. ticket-writing: grilling, to-spec, to-tickets. ticket-quality: ticket-quality.md and the explore gate. automated-check: a lint, hook, test or CI job. coding-standard: CODING_STANDARDS.md, enforced by review. task-skill: a task skill or task prompt. steering: CLAUDE.md and navigation pointers. tooling: the runner, staged inputs, tool economy, information access.",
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
  paths: z
    .array(repoPath)
    .min(1)
    .max(10)
    .describe("The repo-relative files or directories the change touches."),
  impact: z
    .strictObject({
      level: z.enum(IMPACT_LEVELS),
      reason: text(300, "The priced saving and the trade-off."),
    })
    .describe("What the change is worth."),
  effort: z
    .strictObject({
      size: z.enum(EFFORT_SIZES),
      reason: text(300, "Why this size."),
    })
    .describe("What the change costs to build."),
  aspects: z
    .array(z.enum(FACTORY_ASPECTS))
    .min(1)
    .describe("Every quality of the factory the change improves."),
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

export type RetroReport = z.infer<typeof shape>;
export type RetroProposal = z.infer<typeof proposalShape>;

export type RetroResult =
  | { ok: true; body: string; summary: string; proposals: RetroProposal[] }
  | { ok: false; errors: string[] };

export const retroJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

const impactOf = (p: RetroProposal): number => IMPACT_LEVELS.indexOf(p.impact.level) + 1;
const impactPerEffort = (p: RetroProposal): number =>
  impactOf(p) / (EFFORT_SIZES.indexOf(p.effort.size) + 1);

export type GoalSize = {
  impact: RetroProposal["impact"]["level"];
  effort: RetroProposal["effort"]["size"];
  aspects: RetroProposal["aspects"];
};

export function goalSize(proposals: readonly RetroProposal[]): GoalSize | null {
  const impact = IMPACT_LEVELS.findLast((l) => proposals.some((p) => p.impact.level === l));
  const effort = EFFORT_SIZES.findLast((s) => proposals.some((p) => p.effort.size === s));
  if (!impact || !effort) return null;
  const aspects = FACTORY_ASPECTS.filter((a) => proposals.some((p) => p.aspects.includes(a)));
  return { impact, effort, aspects };
}

export function rankProposals(proposals: readonly RetroProposal[]): RetroProposal[] {
  return [...proposals].sort(
    (a, b) =>
      Number(b.worth_a_ticket) - Number(a.worth_a_ticket) ||
      impactPerEffort(b) - impactPerEffort(a) ||
      impactOf(b) - impactOf(a),
  );
}

const renderProposal = (p: RetroProposal): string =>
  `### ${inline(p.title)}\n${renderProposalBody(p)}`;

export const renderEvidence = (p: RetroProposal): string[] => [
  "- **Evidence:**",
  ...p.evidence.map((e) => `  - ${inline(e.cites)}: ${inline(e.happened)}`),
];

export function renderProposalBody(p: RetroProposal): string {
  return [
    `**Impact: ${p.impact.level}** — ${inline(p.impact.reason)} · **Effort: ${p.effort.size}** — ${inline(p.effort.reason)}`,
    "",
    `- **Layer:** ${p.layer}`,
    `- **Repo:** ${p.repo}`,
    `- **Problem:** ${inline(p.problem)}`,
    ...renderEvidence(p),
    `- **Change:** ${inline(p.change)}`,
    `- **Paths:** ${codeList(p.paths)}`,
  ].join("\n");
}

export function splitByWorth<T>(
  items: readonly T[],
  proposalOf: (x: T) => RetroProposal,
): { worth: T[]; skipped: T[] } {
  return {
    worth: items.filter((x) => proposalOf(x).worth_a_ticket),
    skipped: items.filter((x) => !proposalOf(x).worth_a_ticket),
  };
}

const section = (heading: string, ps: readonly RetroProposal[]): string[] => [
  "",
  `## ${heading}`,
  ...(ps.length ? ps.flatMap((p) => ["", renderProposal(p)]) : ["None worth building."]),
];

function renderRanked(summary: string, ranked: readonly RetroProposal[]): string {
  const { worth, skipped } = splitByWorth(ranked, (p) => p);
  return [
    inline(summary),
    ...section("Worth building", worth),
    ...(skipped.length ? section("Not worth building", skipped) : []),
  ].join("\n");
}

export const renderRetroReport = (r: RetroReport): string =>
  renderRanked(r.summary, rankProposals(r.proposals));

export function buildRetroReport(stdout: string, opts: CheckerOptions = {}): RetroResult {
  const parsed = parseJson(stdout);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const checked = shape.safeParse(parsed.data);
  if (!checked.success) return { ok: false, errors: zodErrors(checked.error) };
  const errors = leakErrors(checked.data, opts);
  if (errors.length) return { ok: false, errors };
  const proposals = rankProposals(checked.data.proposals);
  return {
    ok: true,
    body: renderRanked(checked.data.summary, proposals),
    summary: checked.data.summary,
    proposals,
  };
}
