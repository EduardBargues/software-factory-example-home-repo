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

async function sendUntilReceived<T>(request: () => Promise<T>): Promise<T> {
  for (const delay of DEFAULT_DELAYS_MS) {
    try {
      return await request();
    } catch (error) {
      if (failureOf(error).outcome !== "never-sent") throw error;
    }
    await new Promise<void>((resume) => setTimeout(resume, delay));
  }
  return request();
}

const ownerAndName = (fullName: string): { owner: string; repo: string } => {
  const [owner = "", repo = ""] = fullName.split("/");
  return { owner, repo };
};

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

export async function linkSubIssue(
  parent: IssueRef,
  subIssue: CreatedIssue,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrough(fetch);
  await sendUntilReceived(() =>
    rest.issues.addSubIssue({
      ...ownerAndName(parent.repo),
      issue_number: parent.number,
      sub_issue_id: subIssue.id,
    }),
  );
}

export async function rewriteIssue(
  { repo, number }: IssueRef,
  body: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrough(fetch);
  await sendUntilReceived(() =>
    rest.issues.update({ ...ownerAndName(repo), issue_number: number, body }),
  );
}
