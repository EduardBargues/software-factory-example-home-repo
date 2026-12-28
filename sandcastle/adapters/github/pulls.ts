import {
  GithubError,
  UNREADABLE,
  octokitThrowingGithubErrors,
  ownerAndName,
  readUntilAnswered,
  undefinedWhenNotFound,
} from "./client.ts";

export type PullRef = { repo: string; number: number };

export type Pull = { branch: string; merged: boolean; closedAt: string | null };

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

export type PullDiff = { kind: "read"; text: string } | { kind: "too-large" };

const TOO_LARGE = 406;

async function textOf(answer: unknown): Promise<string> {
  try {
    return await new Response(answer as ReadableStream).text();
  } catch {
    throw new GithubError(undefined, UNREADABLE, { outcome: "unknown", reason: UNREADABLE });
  }
}

export async function readPullDiff(
  { repo, number }: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<PullDiff> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  try {
    const text = await readUntilAnswered(async () => {
      const { data } = await rest.pulls.get({
        ...ownerAndName(repo),
        pull_number: number,
        mediaType: { format: "diff" },
        request: { fetch, parseSuccessResponseBody: false },
      });
      return textOf(data);
    });
    return { kind: "read", text };
  } catch (error) {
    if (error instanceof GithubError && error.status === TOO_LARGE) return { kind: "too-large" };
    throw error;
  }
}
