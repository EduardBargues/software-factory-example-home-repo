import { execFile } from "node:child_process";
import { promisify } from "node:util";

export type ChangedLines = { deleted: number; added: number };

export class GitError extends Error {}

const run = promisify(execFile);

const NO = 1;
const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

async function git(checkoutFolder: string, args: string[]): Promise<string> {
  try {
    const options = { cwd: checkoutFolder, maxBuffer: MAX_OUTPUT_BYTES };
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

export async function originRepoOf(checkoutFolder: string): Promise<string | undefined> {
  const args = ["-C", checkoutFolder, "remote", "get-url", "origin"];
  const url = await run("git", args).then(
    ({ stdout }) => stdout.trim(),
    () => "",
  );
  return GITHUB_REPO.exec(url)?.[1];
}
