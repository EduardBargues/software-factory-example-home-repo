import { GithubError } from "../../adapters/github/client.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import { ticketsClosedBy } from "../../adapters/github/histories.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import type { ReviewVerdict } from "./report.ts";

export type PrRef = PullRef;

export type MergeStepRequest = {
  pr: PrRef;
  head: string;
  verdict: ReviewVerdict;
  ticket: IssueRef | null;
};

export type MergeStepReading = MergeStepRequest | { refused: string };

const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;
const NUMBER = /^[1-9]\d*$/;
const COMMIT = /^[0-9a-f]{40}$/;
const VERDICTS: readonly string[] = ["good-as-is", "fixed", "changes-required"];

const USAGE = "usage: merge <owner/name> <pr> <head> <verdict>";

const sameRepo = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase();

async function ticketOf(pr: PrRef, github: typeof fetch): Promise<IssueRef | null> {
  const closed = (await ticketsClosedBy(pr, github)) ?? [];
  const here = closed.filter(({ repo }) => sameRepo(repo, pr.repo));
  const [ticket] = here;
  return here.length === 1 && ticket ? { repo: ticket.repo, number: ticket.number } : null;
}

export async function readMergeStep(
  args: readonly string[],
  github: typeof fetch,
): Promise<MergeStepReading> {
  if (args.length !== 4) return { refused: USAGE };
  const [repo, number, head, verdict] = args as [string, string, string, string];
  if (!REPO.test(repo)) return { refused: `${repo} is not an owner/name` };
  if (!NUMBER.test(number)) return { refused: `${number} is not a PR number` };
  if (!COMMIT.test(head)) return { refused: `${head} is not a commit` };
  if (!VERDICTS.includes(verdict)) return { refused: `${verdict} is not a review verdict` };
  const pr = { repo, number: Number(number) };
  try {
    const ticket = await ticketOf(pr, github);
    return { pr, head, verdict: verdict as ReviewVerdict, ticket };
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    return { refused: `can't read the ticket PR #${number} closes: ${error.message}` };
  }
}
