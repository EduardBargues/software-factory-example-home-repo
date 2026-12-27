import { createIssue, linkSubIssue, rewriteIssue } from "../../adapters/github.ts";
import type { CreatedIssue } from "../../adapters/github.ts";
import { renderRetroTicket, renderSubIssue, renderUnlistedTicket } from "../../retro-post.ts";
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
  | { kind: "filed"; ticket: FiledRetroIssue; subIssues: FiledRetroIssue[] }
  | { kind: "not-filed"; maybePosted: string | null; reason: string };

const filed = ({ repo, number, url }: CreatedIssue): FiledRetroIssue => ({ repo, number, url });

export async function fileRetroReport(
  { origin, summary, ranked }: RetroFilingRequest,
  { github }: RetroFilingDependencies,
): Promise<RetroFilingResult> {
  const filing = { origin, summary, ranked };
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
  for (const proposal of ranked) {
    if (!proposal.worth_a_ticket) {
      listed.push({ proposal });
      continue;
    }
    const subIssue = await fileSubIssue(proposal);
    listed.push({ proposal, filed: subIssue });
    subIssues.push(filed(subIssue));
  }
  await rewriteIssue(ticket, renderRetroTicket(filing, listed).body, github);
  return { kind: "filed", ticket: filed(ticket), subIssues };
}
