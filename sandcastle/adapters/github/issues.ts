import type { Octokit } from "@octokit/rest";
import { z } from "zod";
import {
  octokitReading,
  octokitThrough,
  octokitThrowingGithubErrors,
  failureOf,
  sendUntilReceived,
  readUntilAnswered,
  parsed,
  undefinedWhenNotFound,
  ownerAndName,
  at,
  nameOf,
} from "./client.ts";
import type { IssueRef } from "./client.ts";

export type NewIssue = { repo: string; title: string; body: string; labels: string[] };

export type CreatedIssue = IssueRef & { id: number; url: string };

export type IssueCreation =
  | { kind: "created"; issue: CreatedIssue }
  | { kind: "not-created"; reason: string }
  | { kind: "maybe-created"; reason: string };

export type OpenIssue = CreatedIssue & { title: string; body: string; labels: string[] };

export type OpenIssuesRead =
  | { kind: "read"; issues: OpenIssue[] }
  | { kind: "not-read"; reason: string };

export type Issue = {
  title: string;
  body: string;
  open: boolean;
  labels: string[];
  isPullRequest: boolean;
  createdAt: string;
  authorAssociation: string | null;
};

export type ListedIssue = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  closedAt: string | null;
  body: string;
};

type IssueQuery = { state: "open" | "closed"; since?: string; labels?: string };

const listIssuesAndPulls = (octokit: Octokit, repo: string, query: IssueQuery) =>
  octokit.paginate(octokit.rest.issues.listForRepo, {
    ...ownerAndName(repo),
    ...query,
    per_page: 100,
  });

async function listIssues(octokit: Octokit, repo: string, query: IssueQuery) {
  const listed = await listIssuesAndPulls(octokit, repo, query);
  return listed.filter((issue) => !issue.pull_request);
}

function readOpenLabelled(repo: string, label: string, fetch: typeof globalThis.fetch) {
  const octokit = octokitReading(fetch);
  return readUntilAnswered(() => listIssues(octokit, repo, { state: "open", labels: label }));
}

const repoOf = (apiUrl: string): string => apiUrl.split("/").slice(-2).join("/");

export async function createIssue(
  { repo, title, body, labels }: NewIssue,
  fetch: typeof globalThis.fetch,
): Promise<IssueCreation> {
  const { rest } = octokitThrough(fetch);
  try {
    const { data } = await sendUntilReceived(() =>
      rest.issues.create({ ...ownerAndName(repo), title, body, labels }),
    );
    if (!data.html_url) return { kind: "maybe-created", reason: "GitHub's answer was cut off" };
    return {
      kind: "created",
      issue: { repo, id: data.id, number: data.number, url: data.html_url },
    };
  } catch (error) {
    const { outcome, reason } = failureOf(error);
    if (outcome === "unknown") return { kind: "maybe-created", reason };
    // Stryker disable next-line StringLiteral: callers only tell "created" and "maybe-created" from the rest
    return { kind: "not-created", reason };
  }
}

export async function openIssuesLabelled(
  repo: string,
  label: string,
  fetch: typeof globalThis.fetch,
): Promise<OpenIssuesRead> {
  try {
    const listed = await readOpenLabelled(repo, label, fetch);
    const issues = listed.map(({ id, number, html_url: url, title, body, labels }) => ({
      repo,
      id,
      number,
      url,
      title,
      // Stryker disable next-line StringLiteral: callers only look for a line starting with a retro key
      body: body ?? "",
      labels: labels.map(nameOf),
    }));
    // Stryker disable next-line StringLiteral: callers only tell "not-read" from the rest
    return { kind: "read", issues };
  } catch (error) {
    return { kind: "not-read", reason: failureOf(error).reason };
  }
}

export async function linkSubIssue(
  parent: IssueRef,
  subIssue: CreatedIssue,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await sendUntilReceived(() =>
    rest.issues.addSubIssue({
      ...at(parent),
      sub_issue_id: subIssue.id,
    }),
  );
}

export async function rewriteIssue(
  issue: IssueRef,
  body: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await sendUntilReceived(() => rest.issues.update({ ...at(issue), body }));
}

export async function closeIssue(issue: IssueRef, fetch: typeof globalThis.fetch): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await sendUntilReceived(() =>
    rest.issues.update({ ...at(issue), state: "closed", state_reason: "completed" }),
  );
}

export async function readIssue(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<Issue | undefined> {
  const { rest } = octokitReading(fetch);
  const found = await readUntilAnswered(() => rest.issues.get(at(issue))).catch(
    undefinedWhenNotFound,
  );
  if (!found) return undefined;
  const { title, body, state, labels, created_at: createdAt, author_association } = found.data;
  return {
    title,
    body: body ?? "",
    open: state === "open",
    labels: labels.map(nameOf),
    isPullRequest: found.data.pull_request !== undefined,
    createdAt,
    authorAssociation: author_association ?? null,
  };
}

const BLOCKERS = z.array(
  z.object({ state: z.string(), repository_url: z.string(), number: z.number() }),
);

export async function openBlockersOf(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<IssueRef[]> {
  const octokit = octokitReading(fetch);
  const answer = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.issues.listDependenciesBlockedBy, {
      ...at(issue),
      per_page: 100,
    }),
  );
  return parsed(BLOCKERS, answer)
    .filter((blocker) => blocker.state === "open")
    .map((blocker) => ({ repo: repoOf(blocker.repository_url), number: blocker.number }));
}

const PARENT = z.object({ repository_url: z.string(), number: z.number() });

export async function parentOf(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<IssueRef | undefined> {
  const { rest } = octokitReading(fetch);
  const found = await readUntilAnswered(() => rest.issues.getParent(at(issue))).catch(
    undefinedWhenNotFound,
  );
  if (!found) return undefined;
  const parent = parsed(PARENT, found.data);
  return { repo: repoOf(parent.repository_url), number: parent.number };
}

export type LabelledTicket = { number: number; title: string; labels: string[] };

export async function openTicketsLabelled(
  repo: string,
  label: string,
  fetch: typeof globalThis.fetch,
): Promise<LabelledTicket[]> {
  const listed = await readOpenLabelled(repo, label, fetch);
  return listed.map(({ number, title, labels }) => ({ number, title, labels: labels.map(nameOf) }));
}

export async function issuesOf(
  repo: string,
  { closedSince }: { closedSince: Date },
  fetch: typeof globalThis.fetch,
): Promise<ListedIssue[]> {
  const octokit = octokitReading(fetch);
  const listed = async (query: { state: "open" | "closed"; since?: string }) => {
    const issues = await readUntilAnswered(() => listIssues(octokit, repo, query));
    return issues.map(
      (issue): ListedIssue => ({
        number: issue.number,
        title: issue.title,
        state: query.state === "open" ? "OPEN" : "CLOSED",
        closedAt: issue.closed_at,
        body: issue.body ?? "",
      }),
    );
  };
  const open = await listed({ state: "open" });
  const closed = await listed({ state: "closed", since: closedSince.toISOString() });
  return [...open, ...closed];
}

export async function addLabels(
  issue: IssueRef,
  labels: string[],
  fetch: typeof globalThis.fetch,
): Promise<string[]> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const { data } = await readUntilAnswered(() => rest.issues.addLabels({ ...at(issue), labels }));
  return data.map(nameOf);
}

export async function removeLabel(
  issue: IssueRef,
  name: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await readUntilAnswered(() => rest.issues.removeLabel({ ...at(issue), name })).catch(
    undefinedWhenNotFound,
  );
}

export async function closedPullsLabelled(
  repo: string,
  label: string,
  fetch: typeof globalThis.fetch,
): Promise<number[]> {
  const octokit = octokitReading(fetch);
  const listed = await readUntilAnswered(() =>
    listIssuesAndPulls(octokit, repo, { state: "closed", labels: label }),
  );
  return listed.filter((issue) => issue.pull_request).map(({ number }) => number);
}
