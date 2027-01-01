import type { CreatedIssue, NewIssue } from "../../adapters/github/issues.ts";
import { protectedOf } from "./protected-paths.ts";
import { codeList, inline, shown } from "./report-core.ts";
import {
  describeMissing,
  goalSize,
  renderEvidence,
  renderProposalBody,
  splitByWorth,
} from "./proposals.ts";
import type { GoalSize } from "./proposals.ts";
import type { RetroProposal } from "./report.ts";
import type { StagedRetroCycle } from "./stage.ts";
import { renderList } from "./ticket-list.ts";
import type { Listed } from "./ticket-list.ts";
import { originText, ref } from "./ticket-origin.ts";

export type { Listed } from "./ticket-list.ts";

export type RetroFilingRequest = {
  cycle: StagedRetroCycle;
  summary: string;
  ranked: RetroProposal[];
};

export const RETRO_LABEL = "retro";
const IMPACT_PREFIX = "impact:";

const GOAL_TITLE = /^Retro: #\d/;

export const isRetroSubIssue = ({ title, labels }: { title: string; labels: string[] }): boolean =>
  labels.includes(RETRO_LABEL) &&
  labels.some((l) => l.startsWith(IMPACT_PREFIX)) &&
  !GOAL_TITLE.test(title);

const goalLabels = (size: GoalSize | null): string[] => [
  RETRO_LABEL,
  ...(size
    ? [
        `${IMPACT_PREFIX}${size.impact}`,
        `effort:${size.effort}`,
        ...size.aspects.map((a) => `factory-aspect:${a}`),
      ]
    : []),
];

const retroLabels = (p: RetroProposal): string[] => [
  RETRO_LABEL,
  `${IMPACT_PREFIX}${p.impact.level}`,
  `effort:${p.effort.size}`,
];

export function renderSubIssue(p: RetroProposal, cycle: StagedRetroCycle): NewIssue {
  const touched = protectedOf(p.paths);
  return {
    repo: p.repo,
    title: inline(p.title),
    body: [
      renderProposalBody(p),
      ...(touched.length
        ? [
            "",
            `**For a human.** It touches a protected path (${codeList(touched)}): build it by hand and never label it for the pipeline.`,
          ]
        : []),
      "",
      `From the retro of ${originText(cycle).refs}.`,
    ].join("\n"),
    labels: retroLabels(p),
  };
}
export function renderRecurrence(
  p: RetroProposal,
  cycle: StagedRetroCycle,
  ticket: CreatedIssue,
): string {
  return [
    `Seen again in the retro of ${originText(cycle).refs}, listed in ${ticket.url}.`,
    "",
    ...renderEvidence(p),
  ].join("\n");
}
export const renderUnlistedTicket = ({ cycle, summary, ranked }: RetroFilingRequest): NewIssue =>
  renderTicket(cycle, summary, ranked, []);

export const renderRetroTicket = (
  { cycle, summary }: RetroFilingRequest,
  listed: readonly Listed[],
): NewIssue =>
  renderTicket(
    cycle,
    summary,
    listed.map((l) => l.proposal),
    renderList(listed),
  );

function renderTicket(
  cycle: StagedRetroCycle,
  summary: string,
  proposals: readonly RetroProposal[],
  list: readonly string[],
): NewIssue {
  const size = goalSize(splitByWorth(proposals, (p) => p).worth);
  const { repo, ticket, keptCloudRuns, localRunSummaryFiles, missingRuns } = cycle;
  const text = originText(cycle);
  return {
    repo,
    title: `Retro: #${ticket.number} "${inline(ticket.title)}"`,
    body: [
      "## Why",
      "",
      `- **Problem:** ${shown(summary)}`,
      `- **Origin:** the retro of ${text.refs} (${text.outcome}).`,
      ...(size
        ? [
            `- **Impact:** ${size.impact}`,
            `- **Effort:** ${size.effort}`,
            `- **Aspects:** ${size.aspects.join(", ")}`,
          ]
        : []),
      "",
      ...list,
      "## Origin",
      "",
      `- Ticket: ${ref(repo, ticket.number, ticket.title)}`,
      text.keyLine,
      "- Kept runs:",
      ...(keptCloudRuns.length
        ? keptCloudRuns.map(
            ({ artifactName, workflowRunUrl, artifactUrl }) =>
              `  - [${artifactName}](${workflowRunUrl}) · [artifact](${artifactUrl})`,
          )
        : ["  - none"]),
      ...(localRunSummaryFiles.length
        ? ["- Local runs (not uploaded):", ...localRunSummaryFiles.map((f) => `  - \`${f}\``)]
        : []),
      ...(missingRuns.length
        ? ["- Missing runs:", ...missingRuns.map((run) => `  - ${describeMissing(run)}`)]
        : []),
      ...text.notes,
    ].join("\n"),
    labels: goalLabels(size),
  };
}

export const sameTitle = (t: string): string => inline(t).toLowerCase();
