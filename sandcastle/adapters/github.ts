import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

export type Issue = {
  title: string;
  body: string;
  open: boolean;
  labels: string[];
  createdAt: string;
};

export type ListedIssue = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  closedAt: string | null;
  body: string | null;
};

export type PullRef = { repo: string; number: number };

export type Pull = { branch: string; merged: boolean; closedAt: string | null };

export type Artifact = { name: string; runId: number; expired: boolean };

export type WorkflowRun = { id: number; attempts: number; conclusion: string | null };

export type Job = {
  name: string;
  attempt: number;
  conclusion: string | null;
  startedAt: string;
  steps: { name: string; conclusion: string | null }[];
};

export type FileRef = { repo: string; branch: string; path: string };

export type StoredFile = { text: string; sha: string };

export type Failure = { outcome: "never-sent" | "unknown" | "rejected"; reason: string };

export class GithubError extends Error {
  readonly status: number | undefined;
  readonly failure: Failure;

  constructor(
    status: number | undefined,
    message: string,
    failure: Failure = { outcome: "rejected", reason: message },
  ) {
    super(status === undefined ? message : `${status} ${message}`);
    this.status = status;
    this.failure = failure;
  }
}

const CONNECTING: readonly unknown[] = ["getaddrinfo", "connect"];

const gh = promisify(execFile);

const currentToken = async (): Promise<string> =>
  process.env.GH_TOKEN || (await gh("gh", ["auth", "token"])).stdout.trim();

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
    throw new GithubError(status, error.message, failureOf(error));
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
  if (error instanceof GithubError) return error.failure;
  const networkErrors = networkErrorsOf(error);
  const reason = firstLineOf(networkErrors[0] ?? error);
  if (networkErrors.length > 0 && networkErrors.every(neverConnected)) {
    return { outcome: "never-sent", reason };
  }
  if (!(error instanceof Error && "status" in error)) return { outcome: "rejected", reason };
  if (!("response" in error && error.response)) return { outcome: "unknown", reason };
  const outcome = Number(error.status) >= 500 ? "unknown" : "rejected";
  const answer = reason.startsWith("<") ? "with an HTML page" : reason;
  return { outcome, reason: `${error.status} ${answer}` };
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

const undefinedWhenNotFound = (error: unknown): undefined => {
  if (error instanceof GithubError && error.status === 404) return undefined;
  throw error;
};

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

export async function readIssue(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<Issue | undefined> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const found = await rest.issues.get(at(issue)).catch(undefinedWhenNotFound);
  if (!found) return undefined;
  const { title, body, state, labels, created_at: createdAt } = found.data;
  return {
    title,
    body: body ?? "",
    open: state === "open",
    labels: labels.map(nameOf),
    createdAt,
  };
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

export async function readPull(
  { repo, number }: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<Pull | undefined> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const found = await rest.pulls
    .get({ ...ownerAndName(repo), pull_number: number })
    .catch(undefinedWhenNotFound);
  if (!found) return undefined;
  const { head, merged_at, closed_at } = found.data;
  return { branch: head.ref, merged: merged_at !== null, closedAt: closed_at };
}

export async function artifactsOf(
  repo: string,
  fetch: typeof globalThis.fetch,
): Promise<Artifact[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const artifacts = await octokit.paginate(octokit.rest.actions.listArtifactsForRepo, {
    ...ownerAndName(repo),
    per_page: 100,
  });
  return artifacts.flatMap(({ name, expired, workflow_run }) =>
    workflow_run?.id ? [{ name, expired, runId: workflow_run.id }] : [],
  );
}

export async function workflowRunsSince(
  repo: string,
  workflow: string,
  since: Date,
  fetch: typeof globalThis.fetch,
): Promise<WorkflowRun[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  return octokit.paginate(
    octokit.rest.actions.listWorkflowRuns,
    { ...ownerAndName(repo), workflow_id: workflow, per_page: 100 },
    ({ data }, done) => {
      const recent = data.filter(({ created_at }) => Date.parse(created_at) >= since.getTime());
      if (recent.length < data.length) done();
      return recent.map(({ id, run_attempt, conclusion }) => ({
        id,
        attempts: run_attempt ?? 1,
        conclusion,
      }));
    },
  );
}

export async function jobsOf(
  repo: string,
  runId: number,
  fetch: typeof globalThis.fetch,
): Promise<Job[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const jobs = await octokit.paginate(octokit.rest.actions.listJobsForWorkflowRun, {
    ...ownerAndName(repo),
    run_id: runId,
    filter: "all",
    per_page: 100,
  });
  return jobs.map(({ name, run_attempt, conclusion, started_at, steps }) => ({
    name,
    attempt: run_attempt ?? 1,
    conclusion,
    startedAt: started_at,
    steps: (steps ?? []).map((step) => ({ name: step.name, conclusion: step.conclusion })),
  }));
}

export async function readFromArtifact(
  repo: string,
  { name, runId }: Artifact,
  file: string,
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "artifact-"));
  try {
    await gh("gh", ["run", "download", String(runId), "-R", repo, "-n", name, "-D", folder]);
    return await readFile(join(folder, file), "utf8");
  } finally {
    await rm(folder, { recursive: true });
  }
}

export async function readFileOn(
  { repo, branch, path }: FileRef,
  fetch: typeof globalThis.fetch,
): Promise<StoredFile | undefined> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const found = await rest.repos
    .getContent({ ...ownerAndName(repo), path, ref: branch })
    .catch(undefinedWhenNotFound);
  if (!found) return undefined;
  const { data } = found;
  if (Array.isArray(data) || data.type !== "file" || data.encoding !== "base64") {
    throw new GithubError(undefined, `GitHub did not send the contents of ${path} on ${branch}`);
  }
  return { text: Buffer.from(data.content, "base64").toString("utf8"), sha: data.sha };
}

export async function replaceFileOn(
  { repo, branch, path }: FileRef,
  { text, sha }: StoredFile,
  message: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const content = Buffer.from(text).toString("base64");
  const target = { ...ownerAndName(repo), branch, path };
  await rest.repos.createOrUpdateFileContents({ ...target, sha, content, message });
}

export async function createBranchWithOnly(
  { repo, branch, path }: FileRef,
  text: string,
  message: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const target = ownerAndName(repo);
  const tree = await rest.git.createTree({
    ...target,
    tree: [{ path, mode: "100644", type: "blob", content: text }],
  });
  const commit = await rest.git.createCommit({
    ...target,
    message,
    tree: tree.data.sha,
    parents: [],
  });
  await rest.git.createRef({ ...target, ref: `refs/heads/${branch}`, sha: commit.data.sha });
}
