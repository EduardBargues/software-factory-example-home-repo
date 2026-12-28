import { octokitThrowingGithubErrors, undefinedWhenNotFound, ownerAndName } from "./client.ts";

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
