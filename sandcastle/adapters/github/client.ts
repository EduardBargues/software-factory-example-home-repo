import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Octokit } from "@octokit/rest";
import { z } from "zod";
import { GithubError, failureOf } from "./errors.ts";

export { GithubError, failureOf, firstLineOf } from "./errors.ts";
export type { Failure } from "./errors.ts";
export { isRetryable, readUntilAnswered, sendUntilReceived } from "./retries.ts";

export type IssueRef = { repo: string; number: number };

export const gh = promisify(execFile);

const currentToken = async (): Promise<string> =>
  // Stryker disable next-line MethodExpression: fetch trims a header's value, so gh's line end never reaches GitHub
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
  // Stryker disable next-line OptionalChaining: a failed zod parse always has an issue
  const place = error.issues[0]?.path.join(".");
  throw new GithubError(undefined, `${UNREADABLE} at ${place}`);
}

export const queryAnswer = z.object({
  data: z.unknown(),
  errors: z
    .array(
      z.object({
        type: z.string().optional(),
        path: z.array(z.union([z.string(), z.number()])).optional(),
        message: z.string(),
      }),
    )
    .optional(),
});

export const undefinedWhenNotFound = (error: unknown): undefined => {
  if (error instanceof GithubError && error.status === 404) return undefined;
  throw error;
};

export const ownerAndName = (fullName: string): { owner: string; repo: string } => {
  const [owner, repo] = fullName.split("/") as [string, string];
  return { owner, repo };
};

export const at = ({ repo, number }: IssueRef) => ({ ...ownerAndName(repo), issue_number: number });

export const nameOf = (label: string | { name?: string }): string =>
  // Stryker disable next-line ConditionalExpression,StringLiteral: GitHub's answers give every label as an object with its name
  typeof label === "string" ? label : (label.name ?? "");
