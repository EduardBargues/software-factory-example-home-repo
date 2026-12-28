import {
  at,
  octokitThrowingGithubErrors,
  ownerAndName,
  readUntilAnswered,
  sendUntilReceived,
} from "./client.ts";
import type { IssueRef } from "./client.ts";

export type Comment = { id: number; body: string; byBot: boolean };

export async function commentsOn(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<Comment[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const listed = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.issues.listComments, { ...at(issue), per_page: 100 }),
  );
  return listed.map(({ id, body, user }) => ({
    id,
    body: body ?? "",
    byBot: user?.type === "Bot",
  }));
}

export async function commentOn(
  issue: IssueRef,
  body: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await sendUntilReceived(() => rest.issues.createComment({ ...at(issue), body }));
}

export async function rewriteComment(
  repo: string,
  id: number,
  body: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  await sendUntilReceived(() =>
    rest.issues.updateComment({ ...ownerAndName(repo), comment_id: id, body }),
  );
}
