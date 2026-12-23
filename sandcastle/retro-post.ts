import { messageOf } from "./errors.ts";
import type { Gh } from "./gh.ts";
import { protectedOf } from "./protected-paths.ts";
import { codeList, inline } from "./report-core.ts";
import type { PrOutcome } from "./retro-cycle.ts";
import { rankProposals, renderProposalBody, splitByWorth } from "./retro-report.ts";
import type { RetroProposal } from "./retro-report.ts";

export type RetroOrigin = {
  repo: string;
  ticket: { number: number; title: string } | null;
  pr: { number: number; title: string; url: string; outcome: PrOutcome };
  runs: { name: string; run: string; artifact: string }[];
  local: string[];
  missing: string[];
};

export type RetroFiling = { origin: RetroOrigin; summary: string; proposals: RetroProposal[] };

export type Issue = { repo: string; title: string; body: string; labels: string[] };
export type Filed = { repo: string; id: number; number: number; url: string };

const RETRO_LABEL = "retro";

const ref = (repo: string, number: number, title: string): string =>
  `${repo}#${number} "${inline(title)}"`;

const originRef = (o: RetroOrigin): string =>
  o.ticket
    ? `${ref(o.repo, o.ticket.number, o.ticket.title)}, PR ${ref(o.repo, o.pr.number, o.pr.title)}`
    : `PR ${ref(o.repo, o.pr.number, o.pr.title)}`;

const retroLabels = (p: RetroProposal): string[] => [
  RETRO_LABEL,
  `impact:${p.impact.level}`,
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

const entry = (p: RetroProposal, filed: Filed): string =>
  `1. ${ref(filed.repo, filed.number, p.title)} — impact ${p.impact.level} · effort ${p.effort.size}${forHuman(p) ? " · for a human" : ""}`;

export function renderRetroTicket(
  { origin, summary }: RetroFiling,
  filed: readonly { proposal: RetroProposal; filed: Filed }[],
): Issue {
  const { worth, skipped } = splitByWorth(filed, (f) => f.proposal);
  const list = (fs: typeof filed): string[] => fs.map((f) => entry(f.proposal, f.filed));
  const title = origin.ticket
    ? `Retro: #${origin.ticket.number} "${inline(origin.ticket.title)}"`
    : `Retro: PR #${origin.pr.number} "${inline(origin.pr.title)}"`;
  return {
    repo: origin.repo,
    title,
    body: [
      `Retro of ${originRef(origin)} (${origin.pr.outcome}).`,
      "",
      inline(summary),
      "",
      "## Proposals by impact over effort",
      "",
      ...(filed.length
        ? [
            ...(worth.length ? list(worth) : ["None worth a ticket."]),
            ...(skipped.length ? ["", "### Not worth a ticket", "", ...list(skipped)] : []),
          ]
        : ["No proposals: the cycle shows nothing to improve."]),
      "",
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
    labels: [RETRO_LABEL],
  };
}

function create(gh: Gh, issue: Issue): Filed {
  const out = gh(
    [
      "api",
      "-X",
      "POST",
      `repos/${issue.repo}/issues`,
      "-f",
      `title=${issue.title}`,
      "-f",
      `body=${issue.body}`,
      ...issue.labels.flatMap((l) => ["-f", `labels[]=${l}`]),
      "--jq",
      "{id, number, url: .html_url}",
    ],
    { create: true },
  );
  const { id, number, url } = JSON.parse(out) as { id: number; number: number; url: string };
  return { repo: issue.repo, id, number, url };
}

export function postRetro(filing: RetroFiling, gh: Gh): { ticket: Filed; subIssues: Filed[] } {
  const filed: string[] = [];
  const file = (issue: Issue): Filed => {
    const f = create(gh, issue);
    filed.push(f.url);
    return f;
  };
  try {
    const subs = rankProposals(filing.proposals).map((proposal) => ({
      proposal,
      filed: file(renderSubIssue(proposal, filing.origin)),
    }));
    const ticket = file(renderRetroTicket(filing, subs));
    for (const { filed: sub } of subs) {
      gh(
        [
          "api",
          "-X",
          "POST",
          `repos/${ticket.repo}/issues/${ticket.number}/sub_issues`,
          "-F",
          `sub_issue_id=${sub.id}`,
        ],
        { create: true },
      );
    }
    return { ticket, subIssues: subs.map((s) => s.filed) };
  } catch (err) {
    throw new Error(
      `${messageOf(err).split("\n")[0]}; already filed: ${filed.length ? filed.join(", ") : "nothing"}`,
      { cause: err },
    );
  }
}
