import type { CreatedIssue, NewIssue } from "../../adapters/github/issues.ts";
import { protectedOf } from "./protected-paths.ts";
import { codeList, inline } from "./report-core.ts";
import {
  describeMissing,
  goalSize,
  renderEvidence,
  renderProposalBody,
  splitByWorth,
} from "./proposals.ts";
import type { GoalSize } from "./proposals.ts";
import type { RetroProposal } from "./report.ts";
import type { RetroOrigin, StagedRetroCycle } from "./stage.ts";

export type RetroFilingRequest = {
  cycle: StagedRetroCycle;
  summary: string;
  ranked: RetroProposal[];
};

export const RETRO_LABEL = "retro";

const ref = (repo: string, number: number, title: string): string =>
  `${repo}#${number} "${inline(title)}"`;

export type RetroKey = { kind: RetroOrigin["kind"]; url: string };

const KEY_NAMES: Record<RetroKey["kind"], string> = { pr: "PR", explore: "Explore run" };

const keyLine = ({ kind, url }: RetroKey): string => `- ${KEY_NAMES[kind]}: ${url} (`;

export const isRetroTicketOf = (key: RetroKey, { body }: { body: string }): boolean =>
  body.split("\n").some((line) => line.startsWith(keyLine(key)));

type OriginText = { names: string; endsIn: string; keyLine: string };

function originText({ repo, ticket, origin }: StagedRetroCycle): OriginText {
  const ticketRef = ref(repo, ticket.number, ticket.title);
  if (origin.kind === "pr") {
    const { number, title, url, outcome } = origin.pr;
    return {
      names: `${ticketRef}, PR ${ref(repo, number, title)}`,
      endsIn: outcome,
      keyLine: `${keyLine({ kind: "pr", url })}${outcome})`,
    };
  }
  const { verdict, reason, runUrl } = origin;
  return {
    names: ticketRef,
    endsIn: `explore verdict ${verdict}: ${inline(reason).replace(/\.$/, "")}`,
    keyLine: `${keyLine({ kind: "explore", url: runUrl })}${verdict})`,
  };
}

const originRef = (cycle: StagedRetroCycle): string => originText(cycle).names;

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
      `From the retro of ${originRef(cycle)}.`,
    ].join("\n"),
    labels: retroLabels(p),
  };
}

const forHuman = (p: RetroProposal): boolean => protectedOf(p.paths).length > 0;

type InTicket = { proposal: RetroProposal; filed: CreatedIssue; recurred?: { title: string } };
export type Listed = InTicket | { proposal: RetroProposal; filed?: undefined };

const price = (p: RetroProposal): string =>
  `impact ${p.impact.level} · effort ${p.effort.size}${forHuman(p) ? " · for a human" : ""}`;

const entry = ({ proposal: p, filed, recurred }: InTicket): string =>
  `1. ${ref(filed.repo, filed.number, recurred?.title ?? p.title)} — ${price(p)}${recurred ? " · seen before" : ""}`;

const unfiled = (p: RetroProposal): string[] => [
  "",
  `<details><summary>${inline(p.title)} — ${price(p)}</summary>`,
  "",
  renderProposalBody(p),
  "",
  "</details>",
];

const inTicket = (l: Listed): l is InTicket => l.filed !== undefined;

export function renderRecurrence(
  p: RetroProposal,
  cycle: StagedRetroCycle,
  ticket: CreatedIssue,
): string {
  return [
    `Seen again in the retro of ${originRef(cycle)}, listed in ${ticket.url}.`,
    "",
    ...renderEvidence(p),
  ].join("\n");
}

const entries = (listed: readonly Listed[]): string[] => {
  const filed = listed.filter(inTicket);
  return [
    ...(filed.length ? ["", ...filed.map(entry)] : []),
    ...listed.filter((l) => !inTicket(l)).flatMap((l) => unfiled(l.proposal)),
  ];
};

function renderList(listed: readonly Listed[]): string[] {
  const { worth, skipped } = splitByWorth(listed, (l) => l.proposal);
  return [
    "## Proposals by impact over effort",
    "",
    ...(listed.length
      ? [
          "### Worth building",
          ...(worth.length ? entries(worth) : ["", "None worth building."]),
          ...(skipped.length ? ["", "### Not worth building", ...entries(skipped)] : []),
        ]
      : ["No proposals: the cycle shows nothing to improve."]),
    "",
  ];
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
  const origin = originText(cycle);
  return {
    repo,
    title: `Retro: #${ticket.number} "${inline(ticket.title)}"`,
    body: [
      "## Why",
      "",
      `- **Problem:** ${inline(summary)}`,
      `- **Origin:** the retro of ${origin.names} (${origin.endsIn}).`,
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
      origin.keyLine,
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
      ...(cycle.origin.kind === "pr" && cycle.origin.prDiff === "too-large"
        ? ["- Diff: not staged, GitHub says it is too large"]
        : []),
    ].join("\n"),
    labels: goalLabels(size),
  };
}

export const sameTitle = (t: string): string => inline(t).toLowerCase();
