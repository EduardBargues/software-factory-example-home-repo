import { git } from "./run.ts";

const GITHUB_REPO = /^[^/]*(?:\/\/[^/]*)?github[^/]*[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i;

export const originUrlOf = (checkoutFolder: string): Promise<string> =>
  git(checkoutFolder, ["remote", "get-url", "origin"]).then((url) => url.trim());

const originUrl = (checkoutFolder: string): Promise<string> =>
  // Stryker disable next-line StringLiteral: a placeholder with no GitHub address or owner reads as an empty one does
  originUrlOf(checkoutFolder).catch(() => "");

export async function tagOn(
  checkoutFolder: string,
  remote: string,
  tag: string,
): Promise<string | null> {
  const wanted = `refs/tags/${tag}`;
  for (const line of (await git(checkoutFolder, ["ls-remote", remote, wanted])).split("\n")) {
    const [commit, name] = line.split("\t");
    if (name === wanted && commit) return commit;
  }
  return null;
}

export const originRepoOf = async (checkoutFolder: string): Promise<string | undefined> =>
  GITHUB_REPO.exec(await originUrl(checkoutFolder))?.[1];

export async function originIs(checkoutFolder: string, repo: string): Promise<boolean> {
  const url = await originUrl(checkoutFolder);
  const parts = url.replace(/\/$/, "").split(/[/:]/).reverse();
  // Stryker disable next-line StringLiteral: split always returns a first part, so the default is never used
  const [name = "", owner] = parts;
  return `${owner}/${name.replace(/\.git$/, "")}`.toLowerCase() === repo.toLowerCase();
}
