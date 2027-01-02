import {
  GithubError,
  nameOf,
  octokitReading,
  octokitThrowingGithubErrors,
  ownerAndName,
  parsed,
  queryAnswer,
  readUntilAnswered,
  sendUntilReceived,
  undefinedWhenNotFound,
  unreadableAnswer,
} from "./client.ts";

export type PullRef = { repo: string; number: number };

export type Pull = {
  id: string;
  repo: string;
  title: string;
  body: string;
  url: string;
  open: boolean;
  merged: boolean;
  closedAt: string | null;
  draft: boolean;
  labels: string[];
  baseBranch: string;
  branch: string;
  headCommit: string;
  headRepo: string | null;
  mergeCommit: string | null;
};

export async function readPull(
  { repo, number }: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<Pull | undefined> {
  const { rest } = octokitReading(fetch);
  const found = await readUntilAnswered(() =>
    rest.pulls.get({ ...ownerAndName(repo), pull_number: number }),
  ).catch(undefinedWhenNotFound);
  if (!found) return undefined;
  const { data } = found;
  return {
    id: data.node_id,
    repo: data.base.repo.full_name,
    title: data.title,
    body: data.body ?? "",
    url: data.html_url,
    open: data.state === "open",
    merged: data.merged_at !== null,
    closedAt: data.closed_at,
    draft: data.draft === true,
    labels: data.labels.map(nameOf),
    baseBranch: data.base.ref,
    branch: data.head.ref,
    headCommit: data.head.sha,
    headRepo: data.head.repo?.full_name ?? null,
    mergeCommit: data.merge_commit_sha,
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

export type PullLink = { number: number; url: string };

export async function openPullFrom(
  { repo, branch }: { repo: string; branch: string },
  fetch: typeof globalThis.fetch,
): Promise<PullLink | undefined> {
  const { rest } = octokitReading(fetch);
  const at = ownerAndName(repo);
  const { data } = await readUntilAnswered(() =>
    rest.pulls.list({ ...at, state: "open", head: `${at.owner}:${branch}` }),
  );
  const [pull] = data;
  return pull && { number: pull.number, url: pull.html_url };
}

export type ClosedPull = { number: number; merged: boolean; closedAt: string };

export async function closedPullsFrom(
  { repo, branch }: { repo: string; branch: string },
  fetch: typeof globalThis.fetch,
): Promise<ClosedPull[]> {
  const octokit = octokitReading(fetch);
  const at = ownerAndName(repo);
  const listed = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.pulls.list, {
      ...at,
      state: "closed",
      head: `${at.owner}:${branch}`,
      per_page: 100,
    }),
  );
  return listed
    .map(({ number, merged_at, closed_at }) => ({
      number,
      merged: merged_at !== null,
      closedAt: String(closed_at),
    }))
    .toSorted((a, b) => b.closedAt.localeCompare(a.closedAt));
}

export async function lastClosedPullFrom(
  ref: { repo: string; branch: string },
  fetch: typeof globalThis.fetch,
): Promise<ClosedPull | undefined> {
  const [last] = await closedPullsFrom(ref, fetch);
  return last;
}

export type NewPull = {
  repo: string;
  branch: string;
  baseBranch: string;
  title: string;
  body: string;
};

export async function createDraftPull(
  { repo, branch, baseBranch, title, body }: NewPull,
  fetch: typeof globalThis.fetch,
): Promise<PullLink> {
  const { rest } = octokitReading(fetch);
  const { data } = await sendUntilReceived(() =>
    rest.pulls.create({
      ...ownerAndName(repo),
      head: branch,
      base: baseBranch,
      title,
      body,
      draft: true,
    }),
  );
  return { number: data.number, url: data.html_url };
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
    if (error instanceof GithubError && error.status === TOO_LARGE) {
      // Stryker disable next-line ObjectLiteral,StringLiteral: the only caller tells "read" from the rest
      return { kind: "too-large" };
    }
    throw error;
  }
}

const DRAFT_STATE_CHANGES = {
  draft: "convertPullRequestToDraft",
  ready: "markPullRequestReadyForReview",
};

export async function setDraftState(
  { id }: Pick<Pull, "id">,
  state: "draft" | "ready",
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const change = DRAFT_STATE_CHANGES[state];
  const query = `mutation($id:ID!){${change}(input:{pullRequestId:$id}){pullRequest{isDraft}}}`;
  const octokit = octokitReading(fetch);
  const answer = await readUntilAnswered(() =>
    octokit.request("POST /graphql", { query, variables: { id } }),
  );
  const [error] = parsed(queryAnswer, answer.data).errors ?? [];
  if (error) throw new GithubError(undefined, error.message);
}

export async function filesOf(
  { repo, number }: PullRef,
  fetch: typeof globalThis.fetch,
): Promise<string[]> {
  const octokit = octokitReading(fetch);
  const listed = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.pulls.listFiles, {
      ...ownerAndName(repo),
      pull_number: number,
      per_page: 100,
    }),
  );
  return listed.flatMap(({ filename, previous_filename }) =>
    previous_filename ? [previous_filename, filename] : [filename],
  );
}

export async function squashMerge(
  { repo, number }: PullRef,
  head: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitReading(fetch);
  await sendUntilReceived(() =>
    rest.pulls.merge({
      ...ownerAndName(repo),
      pull_number: number,
      sha: head,
      merge_method: "squash",
    }),
  );
}
