import { GithubError } from "../../adapters/github/client.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import type { PullHistory } from "../../adapters/github/histories.ts";
import { openIssuesLabelled } from "../../adapters/github/issues.ts";
import { isRetroTicketOf } from "./ticket-origin.ts";
import { RETRO_LABEL } from "./tickets.ts";
import type { SecondPostKey } from "./ticket-origin.ts";

export const TICKET_IN_BRANCH = /(?<![A-Za-z0-9])issue-(\d+)(?![A-Za-z0-9])/;

export class StagingStopped extends Error {
  readonly kind: "refused" | "unreadable";

  constructor(kind: "refused" | "unreadable", reason: string) {
    super(reason);
    this.kind = kind;
  }
}

export const refuse = (reason: string): never => {
  throw new StagingStopped("refused", reason);
};

export async function reading<T>(what: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    throw new StagingStopped("unreadable", `can't read ${what}: ${error.failure.reason}`);
  }
}

const refTo = ({ repo, number }: IssueRef): string => `${repo}#${number}`;

const namesOf = (tickets: IssueRef[]): string => tickets.map(refTo).join(", ");
export function ticketOf(prName: string, { repo, branch, closes }: PullHistory): IssueRef {
  const named = TICKET_IN_BRANCH.exec(branch)?.[1];
  if (named) {
    const ticket = { repo, number: Number(named) };
    if (closes.length === 0 || closes.some((closed) => refTo(closed) === refTo(ticket))) {
      return ticket;
    }
    return refuse(
      `${prName}'s branch names ${refTo(ticket)}, but it closes only ${namesOf(closes)}`,
    );
  }
  const [ticket, ...others] = closes;
  if (!ticket) {
    return refuse(
      `${prName} names no ticket: its branch has no issue-<number> and it closes no ticket`,
    );
  }
  if (others.length > 0) {
    return refuse(`${prName} closes several tickets and its branch names none: ${namesOf(closes)}`);
  }
  return ticket;
}

export async function refuseSecondPost(
  name: string,
  { repo, key }: { repo: string; key: SecondPostKey },
  github: typeof fetch,
): Promise<void> {
  const open = await openIssuesLabelled(repo, RETRO_LABEL, github);
  if (open.kind === "not-read") {
    throw new StagingStopped("unreadable", `can't read the open retro issues: ${open.reason}`);
  }
  const earlier = open.issues.find((issue) => isRetroTicketOf(key, issue));
  if (earlier) {
    refuse(`${name} already has an open retro ticket, ${earlier.url}: close it to post another`);
  }
}
