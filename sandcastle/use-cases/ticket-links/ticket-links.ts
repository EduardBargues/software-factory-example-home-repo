import { GithubError } from "../../adapters/github/client.ts";
import { closeIssue, readIssue } from "../../adapters/github/issues.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { looksLikeTicketLabel, ticketsLabelled } from "../../adapters/github/ticket-labels.ts";

export type TicketLinksDependencies = { github: typeof fetch };

export type TicketLinksCheck =
  | { result: "passed"; tickets: number[] }
  | { result: "blocked"; reason: string }
  | { result: "refused"; reason: "pr-not-found" }
  | { result: "failed"; error: string };

export type TicketsClosing =
  | { result: "closed"; tickets: number[] }
  | { result: "refused"; reason: "pr-not-found" | "not-merged" }
  | { result: "failed"; error: string };

const ADD = "add part-of-ticket:<N> or closes-ticket:<N>, N an issue of this repo";

async function failedOnGithub<T>(
  run: () => Promise<T>,
): Promise<T | { result: "failed"; error: string }> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof GithubError) return { result: "failed", error: error.message };
    throw error;
  }
}

const linked = (labels: string[]): number[] => [
  ...new Set([
    ...ticketsLabelled(labels, "part-of-ticket"),
    ...ticketsLabelled(labels, "closes-ticket"),
  ]),
];

export const checkTicketLinks = (
  pr: PullRef,
  { github }: TicketLinksDependencies,
): Promise<TicketLinksCheck> =>
  failedOnGithub(async () => {
    const pull = await readPull(pr, github);
    if (!pull) return { result: "refused", reason: "pr-not-found" };
    const tickets = linked(pull.labels);
    const malformed = pull.labels.find(
      (label) => looksLikeTicketLabel(label) && linked([label]).length === 0,
    );
    if (malformed) return { result: "blocked", reason: `${malformed} is malformed: ${ADD}` };
    if (tickets.length === 0) return { result: "blocked", reason: `no ticket label: ${ADD}` };
    for (const number of tickets) {
      const issue = await readIssue({ repo: pull.repo, number }, github);
      if (!issue || issue.isPullRequest) {
        const label = pull.labels.find((each) => linked([each])[0] === number);
        return { result: "blocked", reason: `${label} names no issue of ${pull.repo}: ${ADD}` };
      }
    }
    return { result: "passed", tickets };
  });

export const closeLinkedTickets = (
  pr: PullRef,
  { github }: TicketLinksDependencies,
): Promise<TicketsClosing> =>
  failedOnGithub(async () => {
    const pull = await readPull(pr, github);
    if (!pull) return { result: "refused", reason: "pr-not-found" };
    if (!pull.merged) return { result: "refused", reason: "not-merged" };
    const closed: number[] = [];
    for (const number of ticketsLabelled(pull.labels, "closes-ticket")) {
      const ticket = { repo: pull.repo, number };
      const issue = await readIssue(ticket, github);
      if (!issue || issue.isPullRequest || !issue.open) continue;
      await closeIssue(ticket, github);
      closed.push(number);
    }
    return { result: "closed", tickets: closed };
  });
