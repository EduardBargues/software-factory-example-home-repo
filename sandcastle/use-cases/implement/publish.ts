import type { IssueRef } from "../../adapters/github/client.ts";
import { addLabels, removeLabel, rewriteIssue } from "../../adapters/github/issues.ts";
import { createDraftPull, openPullFrom } from "../../adapters/github/pulls.ts";
import { ticketLabel } from "../../adapters/github/ticket-labels.ts";
import type { TicketLink } from "../../adapters/github/ticket-labels.ts";
import { hasLaterPrs, withPlan } from "./prs-checklist.ts";
import { publishing } from "./stopped.ts";

type PullRequestText = { title: string; body: string; ticketLabel: string; staleLabel: string };

type Publication = PullRequestText & {
  repo: string;
  branch: string;
  labels: string[];
  push: () => Promise<void>;
};

type Wording = { startedBy: string; brakesRanIn: string; signature: string };

export function pullRequestText(
  ticket: { number: number; title: string; body: string },
  summary: string,
  { startedBy, brakesRanIn, signature }: Wording,
): PullRequestText {
  const later = hasLaterPrs(ticket.body);
  const [link, other]: [TicketLink, TicketLink] = later
    ? ["part-of-ticket", "closes-ticket"]
    : ["closes-ticket", "part-of-ticket"];
  return {
    title: `Implement #${ticket.number}: ${ticket.title}`,
    ticketLabel: ticketLabel(link, ticket.number),
    staleLabel: ticketLabel(other, ticket.number),
    body: [
      `${later ? "Part of" : "Closes"} #${ticket.number} (implemented via ${startedBy}).\n`,
      `${summary.trim()}\n`,
      "---",
      `Draft — the commits went through the pre-commit brakes${brakesRanIn}. Review before marking ready.${signature}`,
    ].join("\n"),
  };
}

export async function writePlan(
  ticket: IssueRef,
  { body, summary }: { body: string; summary: string },
  github: typeof fetch,
): Promise<string> {
  const planned = withPlan(body, summary);
  if (planned !== body) {
    await publishing("write the PRs checklist", { done: [], pullRequest: null }, () =>
      rewriteIssue(ticket, planned, github),
    );
  }
  return planned;
}

export async function publish(
  { repo, branch, labels, ticketLabel: linked, staleLabel, title, body, push }: Publication,
  github: typeof fetch,
): Promise<string> {
  const done: string[] = [];
  const nothingOpen = { done, pullRequest: null };
  await publishing("push the branch", nothingOpen, push);
  done.push("push the branch");
  const found = await publishing("look for an open PR", nothingOpen, () =>
    openPullFrom({ repo, branch }, github),
  );
  const pull =
    found ??
    (await publishing("open the draft PR", nothingOpen, () =>
      createDraftPull({ repo, branch, baseBranch: "main", title, body }, github),
    ));
  done.push(`${found ? "reuse" : "open"} the draft PR ${pull.url}`);
  await publishing("start review", { done, pullRequest: pull.url }, async () => {
    if (found) await removeLabel({ repo, number: pull.number }, staleLabel, github);
    await addLabels({ repo, number: pull.number }, [linked, ...labels], github);
  });
  return pull.url;
}
