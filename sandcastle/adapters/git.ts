import { execFile } from "node:child_process";
import { promisify } from "node:util";

const CREDENTIAL = /(?:TOKEN|SECRET|PASSWORD|KEY|PAT)$/i;
const GITHUB_LOGIN = /^(?:GH|GITHUB)_(?:ENTERPRISE_)?TOKEN$/;
const LATER_STEPS_READ = /^GITHUB_(?:OUTPUT|ENV|PATH|STATE)$/;

const environmentWith = (isKept: (name: string) => boolean): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => isKept(name) || !(CREDENTIAL.test(name) || LATER_STEPS_READ.test(name)),
    ),
  ),
  GIT_NO_REPLACE_OBJECTS: "1",
});

const withoutCredentials = (): NodeJS.ProcessEnv => environmentWith(() => false);

const withGithubLoginOnly = (): NodeJS.ProcessEnv =>
  environmentWith((name) => GITHUB_LOGIN.test(name));

export type ChangedLines = { deleted: number; added: number };

export class GitError extends Error {}

const run = promisify(execFile);

const NO = 1;
const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

async function git(
  checkoutFolder: string,
  args: string[],
  env = withoutCredentials(),
): Promise<string> {
  try {
    const options = { cwd: checkoutFolder, maxBuffer: MAX_OUTPUT_BYTES, env };
    return (await run("git", args, options)).stdout;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const stderr = "stderr" in error ? String(error.stderr).trim() : "";
    throw new GitError(stderr || error.message, { cause: error });
  }
}

async function gitOrNo(checkoutFolder: string, args: string[]): Promise<string | null> {
  try {
    return await git(checkoutFolder, args);
  } catch (error) {
    const cause = error instanceof GitError ? error.cause : undefined;
    if (cause instanceof Error && "code" in cause && cause.code === NO) return null;
    throw error;
  }
}

const objectAt = async (checkoutFolder: string, revision: string): Promise<string | null> => {
  const args = ["rev-parse", "--verify", "--quiet", "--end-of-options", revision];
  return (await gitOrNo(checkoutFolder, args))?.trim() ?? null;
};

export async function ancestorOfHead(
  checkoutFolder: string,
  commit: string,
): Promise<string | null> {
  const found = await objectAt(checkoutFolder, `${commit}^{commit}`);
  if (found === null) return null;
  const isAncestor = await gitOrNo(checkoutFolder, ["merge-base", "--is-ancestor", found, "HEAD"]);
  return isAncestor === null ? null : found;
}

export async function fileAt(
  checkoutFolder: string,
  commit: string,
  path: string,
): Promise<string | null> {
  const blob = await objectAt(checkoutFolder, `${commit}:${path}`);
  return blob === null ? null : git(checkoutFolder, ["cat-file", "blob", blob]);
}

export async function linesChangedSince(
  checkoutFolder: string,
  commit: string,
  path: string,
): Promise<ChangedLines> {
  const settings = ["--unified=0", "--inter-hunk-context=0", "--text", "--no-color"];
  const plain = [...settings, "--no-ext-diff", "--no-textconv"];
  const pathspec = `:(top,literal)${path}`;
  const patch = await git(checkoutFolder, ["diff", ...plain, commit, "HEAD", "--", pathspec]);
  return patch.split("\n").reduce(
    (total, line) => {
      const hunk = HUNK.exec(line);
      if (!hunk) return total;
      const [, deleted = "1", added = "1"] = hunk;
      return { deleted: total.deleted + Number(deleted), added: total.added + Number(added) };
    },
    { deleted: 0, added: 0 },
  );
}

const GITHUB_REPO = /^[^/]*(?:\/\/[^/]*)?github[^/]*[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i;

const originUrl = (checkoutFolder: string): Promise<string> =>
  git(checkoutFolder, ["remote", "get-url", "origin"]).then(
    (url) => url.trim(),
    () => "",
  );

export const originUrlOf = (checkoutFolder: string): Promise<string> =>
  git(checkoutFolder, ["remote", "get-url", "origin"]).then((url) => url.trim());

export async function tagOn(
  checkoutFolder: string,
  remote: string,
  tag: string,
): Promise<string | null> {
  const wanted = `refs/tags/${tag}`;
  for (const line of (await git(checkoutFolder, ["ls-remote", remote, wanted])).split("\n")) {
    const [commit, name] = line.trim().split(/\s+/);
    if (name === wanted && commit) return commit;
  }
  return null;
}

export const originRepoOf = async (checkoutFolder: string): Promise<string | undefined> =>
  GITHUB_REPO.exec(await originUrl(checkoutFolder))?.[1];

export async function originIs(checkoutFolder: string, repo: string): Promise<boolean> {
  const url = await originUrl(checkoutFolder);
  const [name = "", owner] = url.replace(/\/$/, "").split(/[/:]/).reverse();
  return `${owner}/${name.replace(/\.git$/, "")}`.toLowerCase() === repo.toLowerCase();
}

const GH_LOGIN = [
  "-c",
  "credential.helper=",
  "-c",
  "credential.helper=!gh auth git-credential",
] as const;

const gitLoggedIn = (checkoutFolder: string, args: string[]): Promise<string> =>
  git(checkoutFolder, [...GH_LOGIN, ...args], withGithubLoginOnly());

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
