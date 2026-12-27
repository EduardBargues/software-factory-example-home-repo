import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Octokit } from "@octokit/rest";
import { firstLineOf } from "../errors.ts";
import { DEFAULT_DELAYS_MS } from "../gh.ts";

export type NewIssue = { repo: string; title: string; body: string; labels: string[] };

export type IssueRef = { repo: string; number: number };

export type CreatedIssue = IssueRef & { id: number; url: string };

export type IssueCreation =
  | { kind: "created"; issue: CreatedIssue }
  | { kind: "not-created"; reason: string }
  | { kind: "maybe-created"; reason: string };

export type OpenIssue = CreatedIssue & { title: string; labels: string[] };

export type OpenIssuesRead =
  | { kind: "read"; issues: OpenIssue[] }
  | { kind: "not-read"; reason: string };

export type Issue = { title: string; body: string; open: boolean; labels: string[] };

export type ListedIssue = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  closedAt: string | null;
  body: string | null;
};

export class GithubError extends Error {
  readonly status: number | undefined;

  constructor(status: number | undefined, message: string, options?: ErrorOptions) {
    super(status === undefined ? message : `${status} ${message}`, options);
    this.status = status;
  }
}

type Failure = { outcome: "never-sent" | "unknown" | "rejected"; reason: string };

const CONNECTING: readonly unknown[] = ["getaddrinfo", "connect"];

const currentToken = async (): Promise<string> =>
  process.env.GH_TOKEN || (await promisify(execFile)("gh", ["auth", "token"])).stdout.trim();

function octokitThrough(fetch: typeof globalThis.fetch): Octokit {
  const octokit = new Octokit({ request: { fetch } });
  octokit.hook.before("request", async (options) => {
    options.headers.authorization = `token ${await currentToken()}`;
  });
  return octokit;
}

function octokitThrowingGithubErrors(fetch: typeof globalThis.fetch): Octokit {
  const octokit = octokitThrough(fetch);
  octokit.hook.error("request", (error) => {
    const status = "response" in error ? error.response?.status : undefined;
    throw new GithubError(status, error.message, { cause: error.cause });
  });
  return octokit;
}

function networkErrorsOf(error: unknown): unknown[] {
  const fetchError = error instanceof Error ? error.cause : undefined;
  const cause = fetchError instanceof Error ? fetchError.cause : undefined;
  if (cause instanceof AggregateError) return cause.errors;
  return cause === undefined ? [] : [cause];
}

const neverConnected = (error: unknown): boolean =>
  error instanceof Error &&
  (("syscall" in error && CONNECTING.includes(error.syscall)) ||
    ("code" in error && error.code === "UND_ERR_CONNECT_TIMEOUT"));

function failureOf(error: unknown): Failure {
  const networkErrors = networkErrorsOf(error);
  const reason = firstLineOf(networkErrors[0] ?? error);
  if (networkErrors.length > 0 && networkErrors.every(neverConnected)) {
    return { outcome: "never-sent", reason };
  }
  if (!(error instanceof Error && "status" in error)) return { outcome: "rejected", reason };
  if (!("response" in error && error.response)) return { outcome: "unknown", reason };
  const outcome = Number(error.status) >= 500 ? "unknown" : "rejected";
  return { outcome, reason: `${error.status} ${reason}` };
}

async function sendAgainAfter<T>(
  outcomes: readonly Failure["outcome"][],
  request: () => Promise<T>,
): Promise<T> {
  for (const delay of DEFAULT_DELAYS_MS) {
    try {
      return await request();
    } catch (error) {
      if (!outcomes.includes(failureOf(error).outcome)) throw error;
    }
    await new Promise<void>((resume) => setTimeout(resume, delay));
  }
  return request();
}

const sendUntilReceived = <T>(request: () => Promise<T>): Promise<T> =>
  sendAgainAfter(["never-sent"], request);

const readUntilAnswered = <T>(request: () => Promise<T>): Promise<T> =>
  sendAgainAfter(["never-sent", "unknown"], request);

const ownerAndName = (fullName: string): { owner: string; repo: string } => {
  const [owner = "", repo = ""] = fullName.split("/");
  return { owner, repo };
};

const at = ({ repo, number }: IssueRef) => ({ ...ownerAndName(repo), issue_number: number });

async function listIssues(
  octokit: Octokit,
  repo: string,
  query: { state: "open" | "closed"; since?: string; labels?: string },
) {
  const listed = await octokit.paginate(octokit.rest.issues.listForRepo, {
    ...ownerAndName(repo),
    ...query,
    per_page: 100,
  });
  return listed.filter((issue) => !issue.pull_request);
}

const nameOf = (label: string | { name?: string }): string =>
  typeof label === "string" ? label : (label.name ?? "");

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
    return { kind: outcome === "unknown" ? "maybe-created" : "not-created", reason };
  }
}

export async function openIssuesLabelled(
  repo: string,
  label: string,
  fetch: typeof globalThis.fetch,
): Promise<OpenIssuesRead> {
  const octokit = octokitThrough(fetch);
  try {
    const listed = await readUntilAnswered(() =>
      listIssues(octokit, repo, { state: "open", labels: label }),
    );
    const issues = listed.map(({ id, number, html_url: url, title, labels }) => ({
      repo,
      id,
      number,
      url,
      title,
      labels: labels.map(nameOf),
    }));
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
  const { rest } = octokitThrough(fetch);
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
  const { rest } = octokitThrough(fetch);
  await sendUntilReceived(() => rest.issues.update({ ...at(issue), body }));
}

export async function readIssue(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<Issue | undefined> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const found = await rest.issues.get(at(issue)).catch((error: unknown) => {
    if (error instanceof GithubError && error.status === 404) return undefined;
    throw error;
  });
  if (!found) return undefined;
  const { title, body, state, labels } = found.data;
  return { title, body: body ?? "", open: state === "open", labels: labels.map(nameOf) };
}

export async function openBlockersOf(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<IssueRef[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const blockers = await octokit.paginate(octokit.rest.issues.listDependenciesBlockedBy, {
    ...at(issue),
    per_page: 100,
  });
  return blockers
    .filter((blocker) => blocker.state === "open")
    .map((blocker) => ({ repo: repoOf(blocker.repository_url), number: blocker.number }));
}

export async function issuesOf(
  repo: string,
  { closedSince }: { closedSince: Date },
  fetch: typeof globalThis.fetch,
): Promise<ListedIssue[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const listed = async (query: { state: "open" | "closed"; since?: string }) => {
    const issues = await listIssues(octokit, repo, query);
    return issues.map(
      (issue): ListedIssue => ({
        number: issue.number,
        title: issue.title,
        state: query.state === "open" ? "OPEN" : "CLOSED",
        closedAt: issue.closed_at,
        body: issue.body ?? null,
      }),
    );
  };
  const open = await listed({ state: "open" });
  const closed = await listed({ state: "closed", since: closedSince.toISOString() });
  return [...open, ...closed];
}

export async function commentOn(
  issue: IssueRef,
  body: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await sendUntilReceived(() => rest.issues.createComment({ ...at(issue), body }));
}

export async function addLabels(
  issue: IssueRef,
  labels: string[],
  fetch: typeof globalThis.fetch,
): Promise<string[]> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const { data } = await rest.issues.addLabels({ ...at(issue), labels });
  return data.map(nameOf);
}

export async function removeLabel(
  issue: IssueRef,
  name: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await rest.issues.removeLabel({ ...at(issue), name });
}
