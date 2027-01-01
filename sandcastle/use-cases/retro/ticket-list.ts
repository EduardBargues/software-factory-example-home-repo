import type { CreatedIssue } from "../../adapters/github/issues.ts";
import { protectedOf } from "./protected-paths.ts";
import { renderProposalBody, splitByWorth } from "./proposals.ts";
import type { RetroProposal } from "./report.ts";
import { shown } from "./report-core.ts";
import { ref } from "./ticket-origin.ts";

const forHuman = (p: RetroProposal): boolean => protectedOf(p.paths).length > 0;

type InTicket = { proposal: RetroProposal; filed: CreatedIssue; recurred?: { title: string } };
export type Listed = InTicket | { proposal: RetroProposal; filed?: undefined };

const price = (p: RetroProposal): string =>
  `impact ${p.impact.level} · effort ${p.effort.size}${forHuman(p) ? " · for a human" : ""}`;

const entry = ({ proposal: p, filed, recurred }: InTicket): string =>
  `1. ${ref(filed.repo, filed.number, recurred?.title ?? p.title)} — ${price(p)}${recurred ? " · seen before" : ""}`;

const unfiled = (p: RetroProposal): string[] => [
  "",
  `<details><summary>${shown(p.title)} — ${price(p)}</summary>`,
  "",
  renderProposalBody(p),
  "",
  "</details>",
];

const inTicket = (l: Listed): l is InTicket => l.filed !== undefined;
const entries = (listed: readonly Listed[]): string[] => {
  const filed = listed.filter(inTicket);
  return [
    ...(filed.length ? ["", ...filed.map(entry)] : []),
    ...listed.filter((l) => !inTicket(l)).flatMap((l) => unfiled(l.proposal)),
  ];
};
export function renderList(listed: readonly Listed[]): string[] {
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
      : ["No proposals."]),
    "",
  ];
}
