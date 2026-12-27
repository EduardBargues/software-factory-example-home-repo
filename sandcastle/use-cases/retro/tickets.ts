import { protectedOf } from "../../protected-paths.ts";
import { codeList, inline } from "../../report-core.ts";
import type { PrOutcome } from "../../retro-cycle.ts";
import { goalSize, renderEvidence, renderProposalBody, splitByWorth } from "../../retro-report.ts";
import type { GoalSize } from "../../retro-report.ts";
import type { RetroProposal } from "./report.ts";

export type RetroOrigin = {
  repo: string;
  ticket: { number: number; title: string } | null;
  pr: { number: number; title: string; url: string; outcome: PrOutcome };
  runs: { name: string; run: string; artifact: string }[];
  local: string[];
  missing: string[];
};

export type RetroFiling = { origin: RetroOrigin; summary: string; ranked: RetroProposal[] };

export type Issue = { repo: string; title: string; body: string; labels: string[] };
export type Filed = { repo: string; id: number; number: number; url: string };

export const RETRO_LABEL = "retro";

const ref = (repo: string, number: number, title: string): string =>
  `${repo}#${number} "${inline(title)}"`;

const originRef = (o: RetroOrigin): string =>
  o.ticket
    ? `${ref(o.repo, o.ticket.number, o.ticket.title)}, PR ${ref(o.repo, o.pr.number, o.pr.title)}`
    : `PR ${ref(o.repo, o.pr.number, o.pr.title)}`;

const IMPACT_PREFIX = "impact:";

const GOAL_TITLE = /^Retro: (PR )?#\d/;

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

export function renderSubIssue(p: RetroProposal, origin: RetroOrigin): Issue {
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
      `From the retro of ${originRef(origin)}.`,
    ].join("\n"),
    labels: retroLabels(p),
  };
}

const forHuman = (p: RetroProposal): boolean => protectedOf(p.paths).length > 0;

type InTicket = { proposal: RetroProposal; filed: Filed; recurred?: { title: string } };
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

export function renderRecurrence(p: RetroProposal, origin: RetroOrigin, ticket: Filed): string {
  return [
    `Seen again in the retro of ${originRef(origin)}, listed in ${ticket.url}.`,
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

export const renderUnlistedTicket = ({ origin, summary, ranked }: RetroFiling): Issue =>
  renderTicket(origin, summary, ranked, []);

export const renderRetroTicket = (
  { origin, summary }: RetroFiling,
  listed: readonly Listed[],
): Issue =>
  renderTicket(
    origin,
    summary,
    listed.map((l) => l.proposal),
    renderList(listed),
  );

function renderTicket(
  origin: RetroOrigin,
  summary: string,
  proposals: readonly RetroProposal[],
  list: readonly string[],
): Issue {
  const size = goalSize(splitByWorth(proposals, (p) => p).worth);
  const title = origin.ticket
    ? `Retro: #${origin.ticket.number} "${inline(origin.ticket.title)}"`
    : `Retro: PR #${origin.pr.number} "${inline(origin.pr.title)}"`;
  return {
    repo: origin.repo,
    title,
    body: [
      "## Why",
      "",
      `- **Problem:** ${inline(summary)}`,
      `- **Origin:** the retro of ${originRef(origin)} (${origin.pr.outcome}).`,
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
      `- Ticket: ${origin.ticket ? ref(origin.repo, origin.ticket.number, origin.ticket.title) : "none (the PR names no closing issue)"}`,
      `- PR: ${origin.pr.url} (${origin.pr.outcome})`,
      "- Kept runs:",
      ...(origin.runs.length
        ? origin.runs.map((r) => `  - [${r.name}](${r.run}) · [artifact](${r.artifact})`)
        : ["  - none"]),
      ...(origin.local.length
        ? ["- Local runs (not uploaded):", ...origin.local.map((f) => `  - \`${f}\``)]
        : []),
      ...(origin.missing.length
        ? ["- Missing runs:", ...origin.missing.map((m) => `  - ${inline(m)}`)]
        : []),
    ].join("\n"),
    labels: goalLabels(size),
  };
}

export const sameTitle = (t: string): string => inline(t).toLowerCase();
