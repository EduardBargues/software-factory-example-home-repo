import {
  at,
  octokitThrowingGithubErrors,
  ownerAndName,
  readUntilAnswered,
  sendUntilReceived,
} from "./client.ts";
import type { IssueRef } from "./client.ts";

export type Comment = {
  id: number;
  url: string;
  body: string;
  byBot: boolean;
  author: string;
  authorAssociation: string;
};

export async function commentsOn(
  issue: IssueRef,
  fetch: typeof globalThis.fetch,
): Promise<Comment[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const listed = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.issues.listComments, { ...at(issue), per_page: 100 }),
  );
  return listed.map(({ id, html_url, body, user, author_association }) => ({
    id,
    url: html_url,
    // Stryker disable next-line StringLiteral: no caller tells a missing body from any other text without its marker
    body: body ?? "",
    byBot: user?.type === "Bot",
    // Stryker disable next-line StringLiteral: no caller tells a missing author from any other name that isn't theirs
    author: user?.login ?? "",
    authorAssociation: author_association,
  }));
}

export async function commentOn(
  issue: IssueRef,
  body: string,
  fetch: typeof globalThis.fetch,
): Promise<{ id: number; url: string }> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const { data } = await sendUntilReceived(() => rest.issues.createComment({ ...at(issue), body }));
  return { id: data.id, url: data.html_url };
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
