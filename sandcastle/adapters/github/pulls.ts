import {
  GithubError,
  nameOf,
  octokitReading,
  octokitThrowingGithubErrors,
  ownerAndName,
  readUntilAnswered,
  undefinedWhenNotFound,
  unreadableAnswer,
} from "./client.ts";

export type PullRef = { repo: string; number: number };

export type Pull = { branch: string; merged: boolean; closedAt: string | null; body: string };

export async function readPull(
  { repo, number }: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<Pull | undefined> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const found = await rest.pulls
    .get({ ...ownerAndName(repo), pull_number: number })
    .catch(undefinedWhenNotFound);
  if (!found) return undefined;
  const { head, merged_at, closed_at, body } = found.data;
  return {
    branch: head.ref,
    merged: merged_at !== null,
    closedAt: closed_at,
    body: body ?? "",
  };
}

export type OpenPull = {
  number: number;
  title: string;
  branch: string;
  draft: boolean;
  labels: string[];
};

export async function openPullsOf(
  repo: string,
  fetch: typeof globalThis.fetch,
): Promise<OpenPull[]> {
  const octokit = octokitReading(fetch);
  const listed = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.pulls.list, {
      ...ownerAndName(repo),
      state: "open",
      per_page: 100,
    }),
  );
  return listed.map(({ number, title, head, draft, labels }) => ({
    number,
    title,
    branch: head.ref,
    draft: draft === true,
    labels: labels.map(nameOf),
  }));
}

export type PullDiff = { kind: "read"; text: string } | { kind: "too-large" };

const TOO_LARGE = 406;

async function textOf(answer: unknown): Promise<string> {
  try {
    return await new Response(answer as ReadableStream).text();
  } catch {
    throw unreadableAnswer();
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
        request: { parseSuccessResponseBody: false },
      });
      return textOf(data);
    });
    return { kind: "read", text };
  } catch (error) {
    if (error instanceof GithubError && error.status === TOO_LARGE) return { kind: "too-large" };
    throw error;
  }
}
