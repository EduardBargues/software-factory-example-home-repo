import { git, gitLoggedIn } from "./run.ts";

export const commitAt = async (checkoutFolder: string, revision: string): Promise<string> =>
  (await git(checkoutFolder, ["rev-parse", "--verify", `${revision}^{commit}`])).trim();

export async function fetchBranch(checkoutFolder: string, branch: string): Promise<string> {
  const ref = `refs/heads/${branch}`;
  await gitLoggedIn(checkoutFolder, ["fetch", "--quiet", "--no-tags", "origin", ref]);
  return commitAt(checkoutFolder, "FETCH_HEAD");
}

export const changesBetween = (
  checkoutFolder: string,
  base: string,
  head: string,
): Promise<string> =>
  git(checkoutFolder, ["diff", "--no-color", "--no-ext-diff", `${base}...${head}`]);

export const uncommittedFiles = async (checkoutFolder: string): Promise<string[]> =>
  (await git(checkoutFolder, ["status", "--porcelain"]))
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3));

export async function moveLocalBranch(
  checkoutFolder: string,
  branch: string,
  commit: string,
): Promise<void> {
  await git(checkoutFolder, ["worktree", "prune"]);
  await git(checkoutFolder, ["branch", "--force", branch, commit]);
}

export async function pushTo(
  checkoutFolder: string,
  branch: string,
  commit: string,
  remote = "origin",
): Promise<void> {
  const refspec = `${commit}:refs/heads/${branch}`;
  await gitLoggedIn(checkoutFolder, ["push", "--quiet", remote, refspec]);
}

export async function replaceOnOrigin(
  checkoutFolder: string,
  branch: string,
  commit: string,
): Promise<void> {
  const refspec = `${commit}:refs/heads/${branch}`;
  await gitLoggedIn(checkoutFolder, ["push", "--quiet", "--force-with-lease", "origin", refspec]);
}
