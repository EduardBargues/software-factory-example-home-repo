import { codeList, inline } from "../../report-core.ts";
import type { RetroProposal } from "./report.ts";
import type { StagedRetroCycle } from "./stage.ts";

export const IMPACT_LEVELS = ["low", "medium", "high"] as const;
export const EFFORT_SIZES = ["S", "M", "L"] as const;

export const FACTORY_ASPECTS = [
  "autonomy",
  "quality",
  "reliability",
  "speed",
  "cost",
  "security",
  "legibility",
] as const;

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

type MissingRun = StagedRetroCycle["missingRuns"][number];

const WHY_MISSING: Record<MissingRun["reason"], string> = {
  "none-kept": "no run was kept",
  expired: "a kept run expired",
  "still-running": "still running",
};

export const describeMissing = ({ task, reason }: MissingRun): string =>
  `${task}: ${WHY_MISSING[reason]}`;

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

export function renderRetroReport(summary: string, ranked: readonly RetroProposal[]): string {
  const { worth, skipped } = splitByWorth(ranked, (p) => p);
  return [
    inline(summary),
    ...section("Worth building", worth),
    ...(skipped.length ? section("Not worth building", skipped) : []),
  ].join("\n");
}
