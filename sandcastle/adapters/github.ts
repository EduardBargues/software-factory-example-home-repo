import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Octokit } from "@octokit/rest";
import { messageOf } from "../errors.ts";
import { DEFAULT_DELAYS_MS } from "../gh.ts";

export type NewIssue = { repo: string; title: string; body: string; labels: string[] };

export type IssueCreation =
  | { kind: "created"; issue: { repo: string; number: number; url: string } }
  | { kind: "not-created"; reason: string }
  | { kind: "maybe-created"; reason: string };

type Failure = { sent: "no" | "maybe" | "refused"; reason: string };

const NOT_SENT_CODES: readonly unknown[] = [
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
];

const currentToken = async (): Promise<string> =>
  process.env.GH_TOKEN || (await promisify(execFile)("gh", ["auth", "token"])).stdout.trim();

function octokitThrough(fetch: typeof globalThis.fetch): Octokit {
  const octokit = new Octokit({ request: { fetch } });
  octokit.hook.before("request", async (options) => {
    options.headers.authorization = `token ${await currentToken()}`;
  });
  return octokit;
}

const networkCodeOf = (error: unknown): unknown => {
  const fetchError = error instanceof Error ? error.cause : undefined;
  const cause = fetchError instanceof Error ? fetchError.cause : undefined;
  return cause instanceof Error && "code" in cause ? cause.code : undefined;
};

function failureOf(error: unknown): Failure {
  const reason = messageOf(error);
  if (NOT_SENT_CODES.includes(networkCodeOf(error))) return { sent: "no", reason };
  if (!(error instanceof Error && "status" in error)) return { sent: "refused", reason };
  if (!("response" in error && error.response)) return { sent: "maybe", reason };
  const sent = Number(error.status) >= 500 ? "maybe" : "refused";
  return { sent, reason: `${error.status} ${reason}` };
}

async function sendCreate<T>(create: () => Promise<T>): Promise<T> {
  for (const delay of DEFAULT_DELAYS_MS) {
    try {
      return await create();
    } catch (error) {
      if (failureOf(error).sent !== "no") throw error;
    }
    await new Promise<void>((resume) => setTimeout(resume, delay));
  }
  return create();
}

export async function createIssue(
  { repo, title, body, labels }: NewIssue,
  fetch: typeof globalThis.fetch,
): Promise<IssueCreation> {
  const { rest } = octokitThrough(fetch);
  const [owner = "", name = ""] = repo.split("/");
  try {
    const { data } = await sendCreate(() =>
      rest.issues.create({ owner, repo: name, title, body, labels }),
    );
    return { kind: "created", issue: { repo, number: data.number, url: data.html_url } };
  } catch (error) {
    const { sent, reason } = failureOf(error);
    return { kind: sent === "maybe" ? "maybe-created" : "not-created", reason };
  }
}
