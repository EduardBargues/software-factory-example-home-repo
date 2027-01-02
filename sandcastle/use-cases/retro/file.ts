import { GithubError } from "../../adapters/github/client.ts";
import { commentOn } from "../../adapters/github/comments.ts";
import {
  createIssue,
  linkSubIssue,
  openIssuesLabelled,
  rewriteIssue,
} from "../../adapters/github/issues.ts";
import type { Failure } from "../../adapters/github/client.ts";
import type { CreatedIssue, OpenIssue } from "../../adapters/github/issues.ts";
import {
  RETRO_LABEL,
  isRetroSubIssue,
  renderRecurrence,
  renderRetroTicket,
  renderSubIssue,
  renderUnlistedTicket,
  sameTitle,
} from "./tickets.ts";
import type { Listed } from "./ticket-list.ts";
import type { RetroFilingRequest } from "./tickets.ts";
import { plainLine } from "./report-core.ts";
import type { RetroProposal } from "./report.ts";

export type RetroFilingDependencies = { github: typeof fetch };

export type FiledRetroIssue = { repo: string; number: number; url: string };

export type RetroRunEnd = { outcome: "report" | "failure"; detail: string; posted: boolean };

export type RetroFilingResult = { runEnd: RetroRunEnd } & (
  | {
      kind: "filed";
      ticket: FiledRetroIssue;
      subIssues: FiledRetroIssue[];
      recurred: FiledRetroIssue[];
    }
  | {
      kind: "partly-filed";
      ticket: FiledRetroIssue;
      posted: string[];
      maybePosted: string | null;
      reason: string;
    }
  | { kind: "not-filed"; maybePosted: string | null; reason: string }
);

const filed = ({ repo, number, url }: CreatedIssue): FiledRetroIssue => ({ repo, number, url });

const mayHaveBeenCreated = (maybePosted: string | null): string =>
  maybePosted === null ? "" : `; may have been created: ${maybePosted}`;

const notFiled = (reason: string, maybePosted: string | null): RetroFilingResult => ({
  kind: "not-filed",
  maybePosted,
  reason,
  runEnd: {
    outcome: "failure",
    detail: plainLine(`filing failed: ${reason}${mayHaveBeenCreated(maybePosted)}`),
    posted: false,
  },
});

const failureIn = async (change: Promise<unknown>): Promise<Failure | undefined> => {
  try {
    await change;
    return undefined;
  } catch (error) {
    if (error instanceof GithubError) return error.failure;
    throw error;
  }
};

export async function fileRetroReport(
  { cycle, summary, ranked }: RetroFilingRequest,
  { github }: RetroFilingDependencies,
): Promise<RetroFilingResult> {
  const filing = { cycle, summary, ranked };
  const open: OpenIssue[] = [];
  for (const repo of new Set(ranked.map((proposal) => proposal.repo))) {
    const read = await openIssuesLabelled(repo, RETRO_LABEL, github);
    if (read.kind === "not-read") {
      return notFiled(read.reason, null);
    }
    open.push(...read.issues.filter(isRetroSubIssue));
  }
  const seenBefore = ({ repo, title }: RetroProposal): OpenIssue | undefined =>
    open.find((issue) => issue.repo === repo && sameTitle(issue.title) === sameTitle(title));

  const unlisted = renderUnlistedTicket(filing);
  const creation = await createIssue(unlisted, github);
  if (creation.kind !== "created") {
    return notFiled(creation.reason, creation.kind === "maybe-created" ? unlisted.title : null);
  }
  const ticket = creation.issue;

  const posted = [ticket.url];
  const stopped = (reason: string, maybePosted: string | null): RetroFilingResult => ({
    kind: "partly-filed",
    ticket: filed(ticket),
    posted,
    maybePosted,
    reason,
    runEnd: {
      outcome: "failure",
      detail: plainLine(
        `filing stopped part-way through ${ticket.url}: ${reason}${maybePosted === null ? "" : "; it may have been created"}; already posted: ${posted.join(", ")}`,
      ),
      posted: true,
    },
  });

  const listed: Listed[] = [];
  const subIssues: FiledRetroIssue[] = [];
  const recurred: FiledRetroIssue[] = [];
  for (const proposal of ranked) {
    const seen = seenBefore(proposal);
    if (seen) {
      const comment = `a comment on ${seen.url}`;
      const uncommented = await failureIn(
        commentOn(seen, renderRecurrence(proposal, cycle, ticket), github),
      );
      if (uncommented) {
        const maybePosted = uncommented.outcome === "unknown" ? comment : null;
        return stopped(`can't comment on ${seen.url}: ${uncommented.reason}`, maybePosted);
      }
      posted.push(comment);
      listed.push({ proposal, filed: seen, recurred: { title: seen.title } });
      recurred.push(filed(seen));
      continue;
    }
    if (!proposal.worth_a_ticket) {
      listed.push({ proposal });
      continue;
    }
    const wanted = renderSubIssue(proposal, cycle);
    const sub = await createIssue(wanted, github);
    if (sub.kind !== "created") {
      const maybePosted = sub.kind === "maybe-created" ? wanted.title : null;
      return stopped(`can't file "${wanted.title}": ${sub.reason}`, maybePosted);
    }
    const subIssue = sub.issue;
    posted.push(subIssue.url);
    const unlinked = await failureIn(linkSubIssue(ticket, subIssue, github));
    if (unlinked) return stopped(`can't link ${subIssue.url}: ${unlinked.reason}`, null);
    listed.push({ proposal, filed: subIssue });
    subIssues.push(filed(subIssue));
  }
  const notListed = await failureIn(
    rewriteIssue(ticket, renderRetroTicket(filing, listed).body, github),
  );
  if (notListed) {
    return stopped(`can't list the proposals in ${ticket.url}: ${notListed.reason}`, null);
  }
  const detail = `filed ${ticket.url} with ${subIssues.length} sub-issues, ${recurred.length} seen before`;
  return {
    kind: "filed",
    ticket: filed(ticket),
    subIssues,
    recurred,
    runEnd: { outcome: "report", detail, posted: true },
  };
}
