import {
  commentOn,
  createIssue,
  linkSubIssue,
  openIssuesLabelled,
  rewriteIssue,
} from "../../adapters/github.ts";
import type { CreatedIssue, OpenIssue } from "../../adapters/github.ts";
import {
  RETRO_LABEL,
  isRetroSubIssue,
  renderRecurrence,
  renderRetroTicket,
  renderSubIssue,
  renderUnlistedTicket,
  sameTitle,
} from "../../retro-post.ts";
import type { Listed, RetroOrigin } from "../../retro-post.ts";
import type { RetroProposal } from "./report.ts";

export type RetroFilingRequest = {
  origin: RetroOrigin;
  summary: string;
  ranked: RetroProposal[];
};

export type RetroFilingDependencies = { github: typeof fetch };

export type FiledRetroIssue = { repo: string; number: number; url: string };

export type RetroFilingResult =
  | {
      kind: "filed";
      ticket: FiledRetroIssue;
      subIssues: FiledRetroIssue[];
      recurred: FiledRetroIssue[];
    }
  | { kind: "not-filed"; maybePosted: string | null; reason: string };

const filed = ({ repo, number, url }: CreatedIssue): FiledRetroIssue => ({ repo, number, url });

export async function fileRetroReport(
  { origin, summary, ranked }: RetroFilingRequest,
  { github }: RetroFilingDependencies,
): Promise<RetroFilingResult> {
  const filing = { origin, summary, ranked };
  const open: OpenIssue[] = [];
  for (const repo of new Set(ranked.map((proposal) => proposal.repo))) {
    const read = await openIssuesLabelled(repo, RETRO_LABEL, github);
    if (read.kind === "not-read") {
      return { kind: "not-filed", maybePosted: null, reason: read.reason };
    }
    open.push(...read.issues.filter(isRetroSubIssue));
  }
  const seenBefore = ({ repo, title }: RetroProposal): OpenIssue | undefined =>
    open.find((issue) => issue.repo === repo && sameTitle(issue.title) === sameTitle(title));

  const unlisted = renderUnlistedTicket(filing);
  const creation = await createIssue(unlisted, github);
  if (creation.kind !== "created") {
    const maybePosted = creation.kind === "maybe-created" ? unlisted.title : null;
    return { kind: "not-filed", maybePosted, reason: creation.reason };
  }
  const ticket = creation.issue;

  const fileSubIssue = async (proposal: RetroProposal): Promise<CreatedIssue> => {
    const sub = await createIssue(renderSubIssue(proposal, origin), github);
    if (sub.kind !== "created") {
      throw new Error(`filing stopped part-way through ${ticket.url}: ${sub.reason}`);
    }
    await linkSubIssue(ticket, sub.issue, github);
    return sub.issue;
  };

  const listed: Listed[] = [];
  const subIssues: FiledRetroIssue[] = [];
  const recurred: FiledRetroIssue[] = [];
  for (const proposal of ranked) {
    const seen = seenBefore(proposal);
    if (seen) {
      await commentOn(seen, renderRecurrence(proposal, origin, ticket), github);
      listed.push({ proposal, filed: seen, recurred: { title: seen.title } });
      recurred.push(filed(seen));
      continue;
    }
    if (!proposal.worth_a_ticket) {
      listed.push({ proposal });
      continue;
    }
    const subIssue = await fileSubIssue(proposal);
    listed.push({ proposal, filed: subIssue });
    subIssues.push(filed(subIssue));
  }
  await rewriteIssue(ticket, renderRetroTicket(filing, listed).body, github);
  return { kind: "filed", ticket: filed(ticket), subIssues, recurred };
}
