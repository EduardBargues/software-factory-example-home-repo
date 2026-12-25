import { firstLineOf } from "../errors.ts";
import { jsonLines } from "../gh.ts";
import type { Gh } from "../gh.ts";
import { protectedOf } from "../protected-paths.ts";
import { codeList, inline } from "../report-core.ts";
import type { PrOutcome } from "../retro-cycle.ts";
import { renderEvidence, renderProposalBody, splitByWorth } from "./report.ts";
import type { RetroProposal } from "./report.ts";

export type RetroOrigin = {
  repo: string;
  ticket: { number: number; title: string } | null;
  pr: { number: number; title: string; url: string; outcome: PrOutcome };
  runs: { name: string; run: string; artifact: string }[];
  local: string[];
  missing: string[];
};

type RetroFiling = { origin: RetroOrigin; summary: string; proposals: RetroProposal[] };

type Issue = { repo: string; title: string; body: string; labels: string[] };
type Filed = { repo: string; id: number; number: number; url: string };

const RETRO_LABEL = "retro";

const ref = (repo: string, number: number, title: string): string =>
  `${repo}#${number} "${inline(title)}"`;

const originRef = (o: RetroOrigin): string =>
  o.ticket
    ? `${ref(o.repo, o.ticket.number, o.ticket.title)}, PR ${ref(o.repo, o.pr.number, o.pr.title)}`
    : `PR ${ref(o.repo, o.pr.number, o.pr.title)}`;

const IMPACT_PREFIX = "impact:";

const isRetroSubIssue = (labels: readonly string[]): boolean =>
  labels.includes(RETRO_LABEL) && labels.some((l) => l.startsWith(IMPACT_PREFIX));

const retroLabels = (p: RetroProposal): string[] => [
  RETRO_LABEL,
  `${IMPACT_PREFIX}${p.impact.level}`,
  `effort:${p.effort.size}`,
];

function renderSubIssue(p: RetroProposal, origin: RetroOrigin): Issue {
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

type Listed = { proposal: RetroProposal; filed: Filed; recurred?: { title: string } };

const entry = ({ proposal: p, filed, recurred }: Listed): string =>
  `1. ${ref(filed.repo, filed.number, recurred?.title ?? p.title)} — impact ${p.impact.level} · effort ${p.effort.size}${forHuman(p) ? " · for a human" : ""}${recurred ? " · seen before" : ""}`;

function renderRecurrence(p: RetroProposal, origin: RetroOrigin, ticket: Filed): string {
  return [
    `Seen again in the retro of ${originRef(origin)}, listed in ${ticket.url}.`,
    "",
    ...renderEvidence(p),
  ].join("\n");
}

function renderRetroTicket({ origin, summary }: RetroFiling, filed: readonly Listed[]): Issue {
  const { worth, skipped } = splitByWorth(filed, (f) => f.proposal);
  const list = (fs: readonly Listed[]): string[] => fs.map(entry);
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
            "### Worth building",
            "",
            ...(worth.length ? list(worth) : ["None worth building."]),
            ...(skipped.length ? ["", "### Not worth building", "", ...list(skipped)] : []),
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

type OpenSub = Filed & { title: string };

const sameTitle = (t: string): string => inline(t).toLowerCase();

function openRetroSubIssues(gh: Gh, repo: string): OpenSub[] {
  return jsonLines<OpenSub & { labels: string[] }>(
    gh([
      "api",
      `repos/${repo}/issues?state=open&labels=${RETRO_LABEL}&per_page=100`,
      "--paginate",
      "--jq",
      ".[] | select(.pull_request | not) | {id, number, url: .html_url, title, labels: [.labels[].name]}",
    ]),
  )
    .filter((i) => isRetroSubIssue(i.labels))
    .map(({ id, number, url, title }) => ({ repo, id, number, url, title }));
}

function comment(gh: Gh, sub: Filed, body: string): string {
  const out = gh(
    [
      "api",
      "-X",
      "POST",
      `repos/${sub.repo}/issues/${sub.number}/comments`,
      "-f",
      `body=${body}`,
      "--jq",
      "{url: .html_url}",
    ],
    { create: true },
  );
  return (JSON.parse(out) as { url: string }).url;
}

type Posted = { ticket: Filed; subIssues: Filed[]; recurred: Filed[] };

export const filedLine = ({ ticket, subIssues, recurred }: Posted): string =>
  `filed ${ticket.url} with ${subIssues.length} sub-issues, ${recurred.length} seen before`;

export function postRetro(filing: RetroFiling, gh: Gh): Posted {
  const posted: string[] = [];
  const file = (issue: Issue): Filed => {
    const f = create(gh, issue);
    posted.push(f.url);
    return f;
  };
  const open = new Map<string, OpenSub[]>();
  const openIn = (repo: string): OpenSub[] => {
    if (!open.has(repo)) open.set(repo, openRetroSubIssues(gh, repo));
    return open.get(repo) ?? [];
  };
  try {
    const listed: Listed[] = filing.proposals.map((proposal) => {
      const match = openIn(proposal.repo).find(
        (o) => sameTitle(o.title) === sameTitle(proposal.title),
      );
      if (!match) {
        const filed = file(renderSubIssue(proposal, filing.origin));
        openIn(proposal.repo).push({ ...filed, title: proposal.title });
        return { proposal, filed };
      }
      const { repo, id, number, url, title } = match;
      return { proposal, filed: { repo, id, number, url }, recurred: { title } };
    });
    const subs = listed.filter((l) => !l.recurred).map((l) => l.filed);
    const recurred = listed.filter((l) => l.recurred).map((l) => l.filed);
    const ticket = file(renderRetroTicket(filing, listed));
    for (const l of listed.filter((x) => x.recurred)) {
      posted.push(comment(gh, l.filed, renderRecurrence(l.proposal, filing.origin, ticket)));
    }
    for (const sub of subs) {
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
    return { ticket, subIssues: subs, recurred };
  } catch (err) {
    throw new Error(
      `${firstLineOf(err)}; already posted: ${posted.length ? posted.join(", ") : "nothing"}`,
      { cause: err },
    );
  }
}
