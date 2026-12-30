import { z } from "zod";
import {
  GithubError,
  readUntilAnswered,
  octokitReading,
  parsed,
  queryAnswer,
  ownerAndName,
  at,
} from "./client.ts";
import type { IssueRef } from "./client.ts";
import type { PullRef } from "./pulls.ts";

export type Commit = { oid: string; headline: string; at: string; authors: string[] };

export type PullHistory = {
  repo: string;
  title: string;
  body: string;
  url: string;
  branch: string;
  mergedAt: string | null;
  closedAt: string | null;
  closes: IssueRef[];
  commits: Commit[];
};

export type ReviewComment = { author: string | null; path: string; body: string; at: string };

export type TimelineEvent = {
  event: string;
  at: string | null;
  actor: string | null;
  label?: string | null;
  body?: string | null;
  source?: string | null;
};

export type IssueEdit = { at: string; editor: string | null; diff: string | null };

export type LinkedIssue = { number: number; title: string; state?: string };

export type IssueHistory = {
  number: number;
  title: string;
  body: string;
  state: string;
  labels: string[];
  edits: IssueEdit[];
  parent: (LinkedIssue & { body: string }) | null;
  subIssues: LinkedIssue[];
  blockedBy: LinkedIssue[];
  blocking: LinkedIssue[];
};

const nodesOf = <T>(shape: z.ZodType<T>) =>
  z.object({ nodes: z.array(shape) }).transform(({ nodes }) => nodes);

const account = z.object({ login: z.string() }).nullish();

const repositoryName = z.object({ nameWithOwner: z.string() });

const linkedIssue = z.object({ number: z.number(), title: z.string(), state: z.string() });

async function queryIn<T>(
  { repo, number }: IssueRef,
  { query, shape }: { query: string; shape: z.ZodType<T> },
  fetch: typeof globalThis.fetch,
): Promise<T | undefined> {
  const octokit = octokitReading(fetch);
  const { owner, repo: name } = ownerAndName(repo);
  return readUntilAnswered(async () => {
    const answer = await octokit.request("POST /graphql", {
      query,
      variables: { owner, name, number },
    });
    const { data, errors: [error] = [] } = parsed(queryAnswer, answer.data);
    if (!error) return parsed(z.object({ repository: shape }), data).repository;
    const { type, path, message } = error;
    if (type === "NOT_FOUND" && path?.length === 2) return undefined;
    const outcome = type === undefined ? "unknown" : "rejected";
    throw new GithubError(undefined, message, { outcome, reason: message });
  });
}

const PULL_HISTORY = {
  query: `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){
    pullRequest(number:$number){
      title body url mergedAt closedAt headRefName repository{nameWithOwner}
      closingIssuesReferences(first:50){nodes{number repository{nameWithOwner}}}
      commits(last:100){nodes{commit{
        oid messageHeadline committedDate authors(first:10){nodes{name user{login}}}}}}}}}`,
  shape: z.object({
    pullRequest: z.object({
      title: z.string(),
      body: z.string(),
      url: z.string(),
      mergedAt: z.string().nullable(),
      closedAt: z.string().nullable(),
      headRefName: z.string(),
      repository: repositoryName,
      closingIssuesReferences: nodesOf(
        z.object({ number: z.number(), repository: repositoryName }),
      ),
      commits: nodesOf(
        z.object({
          commit: z.object({
            oid: z.string(),
            messageHeadline: z.string(),
            committedDate: z.string(),
            authors: nodesOf(z.object({ name: z.string().nullable(), user: account })),
          }),
        }),
      ),
    }),
  }),
};

export async function readPullHistory(
  pull: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<PullHistory | undefined> {
  const found = await queryIn(pull, PULL_HISTORY, fetch);
  if (!found) return undefined;
  const { title, body, url, mergedAt, closedAt, ...rest } = found.pullRequest;
  return {
    repo: rest.repository.nameWithOwner,
    title,
    body,
    url,
    mergedAt,
    closedAt,
    branch: rest.headRefName,
    closes: rest.closingIssuesReferences.map(({ number, repository }) => ({
      repo: repository.nameWithOwner,
      number,
    })),
    commits: rest.commits.map(({ commit }) => ({
      oid: commit.oid,
      headline: commit.messageHeadline,
      at: commit.committedDate,
      authors: commit.authors.flatMap(({ name, user }) => user?.login ?? name ?? []),
    })),
  };
}

const CLOSED_TICKETS = {
  query: `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){
    pullRequest(number:$number){
      closingIssuesReferences(first:50){nodes{number title body authorAssociation repository{nameWithOwner}}}}}}`,
  shape: z.object({
    pullRequest: z.object({
      closingIssuesReferences: nodesOf(
        z.object({
          number: z.number(),
          title: z.string(),
          body: z.string(),
          authorAssociation: z.string().nullish(),
          repository: repositoryName,
        }),
      ),
    }),
  }),
};

export type ClosedTicket = IssueRef & { title: string; body: string; byCollaborator: boolean };

const COLLABORATORS = ["OWNER", "MEMBER", "COLLABORATOR"];

export async function ticketsClosedBy(
  pull: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<ClosedTicket[] | undefined> {
  const found = await queryIn(pull, CLOSED_TICKETS, fetch);
  return found?.pullRequest.closingIssuesReferences.map(
    ({ repository, authorAssociation, ...ticket }) => ({
      ...ticket,
      repo: repository.nameWithOwner,
      byCollaborator: COLLABORATORS.includes(authorAssociation ?? ""),
    }),
  );
}

const ISSUE_HISTORY = {
  query: `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){
    issue(number:$number){
      number title body state labels(first:50){nodes{name}}
      userContentEdits(last:50){nodes{createdAt editor{login} diff}}
      parent{number title body}
      subIssues(first:50){nodes{number title state}}
      blockedBy(first:50){nodes{number title state}}
      blocking(first:50){nodes{number title state}}}}}`,
  shape: z.object({
    issue: z.object({
      number: z.number(),
      title: z.string(),
      body: z.string(),
      state: z.string(),
      labels: nodesOf(z.object({ name: z.string() })),
      userContentEdits: nodesOf(
        z.object({ createdAt: z.string(), editor: account, diff: z.string().nullable() }),
      ),
      parent: z.object({ number: z.number(), title: z.string(), body: z.string() }).nullable(),
      subIssues: nodesOf(linkedIssue),
      blockedBy: nodesOf(linkedIssue),
      blocking: nodesOf(linkedIssue),
    }),
  }),
};

export async function readIssueHistory(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<IssueHistory | undefined> {
  const found = await queryIn(issue, ISSUE_HISTORY, fetch);
  if (!found) return undefined;
  const { labels, userContentEdits, ...rest } = found.issue;
  return {
    ...rest,
    labels: labels.map(({ name }) => name),
    edits: userContentEdits.map(({ createdAt, editor, diff }) => ({
      at: createdAt,
      editor: editor?.login ?? null,
      diff,
    })),
  };
}

const timelineEvents = z.array(
  z.object({
    event: z.string(),
    created_at: z.string().nullish(),
    submitted_at: z.string().nullish(),
    actor: account,
    user: account,
    author: z.object({ name: z.string(), date: z.string() }).nullish(),
    label: z.object({ name: z.string() }).nullish(),
    body: z.string().nullish(),
    source: z
      .object({ issue: z.object({ number: z.number(), title: z.string() }).nullish() })
      .nullish(),
  }),
);

export async function timelineOf(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<TimelineEvent[]> {
  const octokit = octokitReading(fetch);
  const listed: unknown = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.issues.listEventsForTimeline, { ...at(issue), per_page: 100 }),
  );
  return parsed(timelineEvents, listed).map(({ event, actor, user, author, ...rest }) => ({
    event,
    at: rest.created_at ?? rest.submitted_at ?? author?.date ?? null,
    actor: actor?.login ?? user?.login ?? author?.name ?? null,
    label: rest.label?.name ?? null,
    body: rest.body ?? null,
    source: rest.source?.issue ? `#${rest.source.issue.number} ${rest.source.issue.title}` : null,
  }));
}

const reviewComments = z.array(
  z.object({ user: account, path: z.string(), body: z.string(), created_at: z.string() }),
);

export async function reviewCommentsOn(
  { repo, number }: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<ReviewComment[]> {
  const octokit = octokitReading(fetch);
  const listed: unknown = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.pulls.listReviewComments, {
      ...ownerAndName(repo),
      pull_number: number,
      per_page: 100,
    }),
  );
  return parsed(reviewComments, listed).map(({ user, path, body, created_at }) => ({
    author: user?.login ?? null,
    path,
    body,
    at: created_at,
  }));
}
