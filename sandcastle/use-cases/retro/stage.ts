import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GithubError } from "../../adapters/github/client.ts";
import {
  readIssueHistory,
  readPullHistory,
  reviewCommentsOn,
  timelineOf,
} from "../../adapters/github/histories.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import type { PullHistory, TimelineEvent } from "../../adapters/github/histories.ts";
import { renderPr, renderTicket } from "../../retro-cycle.ts";
import type { Comment } from "../../retro-cycle.ts";

export type RetroStagingRequest = { repo: string; pr: number };

export type RetroStagingDependencies = { github: typeof fetch; stageDir: string };

export type StagedRetroOrigin = {
  repo: string;
  ticket: { number: number; title: string };
  pr: { number: number; title: string; url: string; outcome: "merged" | "closed" };
};

export type RetroStaging =
  | { kind: "staged"; origin: StagedRetroOrigin }
  | { kind: "refused"; reason: string }
  | { kind: "unreadable"; reason: string };

const TICKET_IN_BRANCH = /(?<![A-Za-z0-9])issue-(\d+)(?![A-Za-z0-9])/;

class StagingStopped extends Error {
  readonly kind: "refused" | "unreadable";

  constructor(kind: "refused" | "unreadable", reason: string) {
    super(reason);
    this.kind = kind;
  }
}

const refuse = (reason: string): never => {
  throw new StagingStopped("refused", reason);
};

async function reading<T>(what: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    throw new StagingStopped("unreadable", `can't read ${what}: ${error.failure.reason}`);
  }
}

const refTo = ({ repo, number }: IssueRef): string => `${repo}#${number}`;

const namesOf = (tickets: IssueRef[]): string => tickets.map(refTo).join(", ");

function ticketOf(prName: string, { repo, branch, closes }: PullHistory): IssueRef {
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
  if (ticket.repo !== repo) {
    return refuse(`${prName} closes only a ticket in another repo: ${refTo(ticket)}`);
  }
  return ticket;
}

const isComment = ({ event }: TimelineEvent): boolean => event === "commented";

const commentIn = ({ actor, body, at }: TimelineEvent): Comment => ({
  author: actor ?? "?",
  body: body ?? "",
  at: at ?? "",
});

async function stage(
  { repo: askedRepo, pr: number }: RetroStagingRequest,
  { github, stageDir }: RetroStagingDependencies,
): Promise<StagedRetroOrigin> {
  const prName = `PR #${number}`;
  const pull =
    (await reading(prName, readPullHistory({ repo: askedRepo, number }, github))) ??
    refuse(`${askedRepo} has no ${prName}`);
  const { repo } = pull;
  if (!pull.closedAt) return refuse(`${prName} is still open`);
  const ref = ticketOf(prName, pull);
  const ticket =
    (await reading(`ticket #${ref.number}`, readIssueHistory(ref, github))) ??
    refuse(`${repo} has no ticket #${ref.number}, which ${prName} names`);

  const ticketTimeline = await reading(
    `the timeline of ticket #${ref.number}`,
    timelineOf(ref, github),
  );
  const timeline = await reading(`the timeline of ${prName}`, timelineOf({ repo, number }, github));
  const reviewComments = await reading(
    `the review comments of ${prName}`,
    reviewCommentsOn({ repo, number }, github),
  );
  const comments = [
    ...timeline.filter(isComment).map(commentIn),
    ...reviewComments.map(({ author, path, body, at }) => ({
      author: author ?? "?",
      body: `On ${path}: ${body}`,
      at,
    })),
  ].toSorted((a, b) => a.at.localeCompare(b.at));

  const { title, url, branch, mergedAt } = pull;
  const files = {
    "pr.md": renderPr({
      ...pull,
      number,
      headRefName: branch,
      comments,
      timeline: timeline.filter((event) => !isComment(event)),
    }),
    "ticket.md": renderTicket({
      ...ticket,
      parentBody: ticket.parent?.body ?? null,
      timeline: ticketTimeline,
    }),
  };
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(stageDir, name), text);

  return {
    repo,
    ticket: { number: ticket.number, title: ticket.title },
    pr: { number, title, url, outcome: mergedAt ? "merged" : "closed" },
  };
}

export async function stageRetro(
  request: RetroStagingRequest,
  dependencies: RetroStagingDependencies,
): Promise<RetroStaging> {
  try {
    return { kind: "staged", origin: await stage(request, dependencies) };
  } catch (error) {
    if (error instanceof StagingStopped) return { kind: error.kind, reason: error.message };
    throw error;
  }
}
