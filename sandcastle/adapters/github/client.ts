import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Octokit } from "@octokit/rest";
import { z } from "zod";
import { firstLineOf } from "../../errors.ts";
import { DEFAULT_DELAYS_MS, isRetryable } from "../../gh.ts";

export type IssueRef = { repo: string; number: number };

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

export const gh = promisify(execFile);

export function ghErrorOf(error: unknown, withoutPrefix = ""): GithubError {
  const said = error instanceof Error && "stderr" in error ? String(error.stderr).trim() : "";
  const reason = firstLineOf(said || error).replace(withoutPrefix, "");
  const outcome = isRetryable(error) ? "unknown" : "rejected";
  return new GithubError(undefined, reason, { outcome, reason });
}

const currentToken = async (): Promise<string> =>
  process.env.GH_TOKEN || (await gh("gh", ["auth", "token"])).stdout.trim();

export function octokitThrough(fetch: typeof globalThis.fetch): Octokit {
  const octokit = new Octokit({ request: { fetch } });
  octokit.hook.before("request", async (options) => {
    options.headers.authorization = `token ${await currentToken()}`;
  });
  return octokit;
}

export function octokitThrowingGithubErrors(fetch: typeof globalThis.fetch): Octokit {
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

export function failureOf(error: unknown): Failure {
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

export const sendUntilReceived = <T>(request: () => Promise<T>): Promise<T> =>
  sendAgainAfter(["never-sent"], request);

export const readUntilAnswered = <T>(request: () => Promise<T>): Promise<T> =>
  sendAgainAfter(["never-sent", "unknown"], request);

const UNREADABLE = "GitHub's answer is unreadable";

export const unreadableAnswer = (): GithubError =>
  new GithubError(undefined, UNREADABLE, { outcome: "unknown", reason: UNREADABLE });

export function octokitReading(fetch: typeof globalThis.fetch): Octokit {
  const octokit = octokitThrowingGithubErrors(fetch);
  octokit.hook.after("request", ({ data }) => {
    if (typeof data !== "string") return;
    throw unreadableAnswer();
  });
  return octokit;
}

export function parsed<T>(shape: z.ZodType<T>, answer: unknown): T {
  const { data, error } = shape.safeParse(answer);
  if (!error) return data;
  const place = error.issues[0]?.path.join(".");
  throw new GithubError(undefined, `${UNREADABLE} at ${place}`);
}

export const undefinedWhenNotFound = (error: unknown): undefined => {
  if (error instanceof GithubError && error.status === 404) return undefined;
  throw error;
};

export const ownerAndName = (fullName: string): { owner: string; repo: string } => {
  const [owner = "", repo = ""] = fullName.split("/");
  return { owner, repo };
};

export const at = ({ repo, number }: IssueRef) => ({ ...ownerAndName(repo), issue_number: number });

export const nameOf = (label: string | { name?: string }): string =>
  typeof label === "string" ? label : (label.name ?? "");
