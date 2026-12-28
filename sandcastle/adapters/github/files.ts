import {
  GithubError,
  octokitThrowingGithubErrors,
  undefinedWhenNotFound,
  ownerAndName,
} from "./client.ts";

export type FileRef = { repo: string; branch: string; path: string };

export type StoredFile = { text: string; sha: string };

export async function readFileOn(
  { repo, branch, path }: FileRef,
  fetch: typeof globalThis.fetch,
): Promise<StoredFile | undefined> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const found = await rest.repos
    .getContent({ ...ownerAndName(repo), path, ref: branch })
    .catch(undefinedWhenNotFound);
  if (!found) return undefined;
  const { data } = found;
  if (Array.isArray(data) || data.type !== "file" || data.encoding !== "base64") {
    throw new GithubError(undefined, `GitHub did not send the contents of ${path} on ${branch}`);
  }
  return { text: Buffer.from(data.content, "base64").toString("utf8"), sha: data.sha };
}

export async function replaceFileOn(
  { repo, branch, path }: FileRef,
  { text, sha }: StoredFile,
  message: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const content = Buffer.from(text).toString("base64");
  const target = { ...ownerAndName(repo), branch, path };
  await rest.repos.createOrUpdateFileContents({ ...target, sha, content, message });
}

export async function createBranchWithOnly(
  { repo, branch, path }: FileRef,
  text: string,
  message: string,
  fetch: typeof globalThis.fetch,
): Promise<void> {
  const { rest } = octokitThrowingGithubErrors(fetch);
  const target = ownerAndName(repo);
  const tree = await rest.git.createTree({
    ...target,
    tree: [{ path, mode: "100644", type: "blob", content: text }],
  });
  const commit = await rest.git.createCommit({
    ...target,
    message,
    tree: tree.data.sha,
    parents: [],
  });
  await rest.git.createRef({ ...target, ref: `refs/heads/${branch}`, sha: commit.data.sha });
}
