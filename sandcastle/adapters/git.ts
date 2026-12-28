import { execFile } from "node:child_process";
import { promisify } from "node:util";

export type ChangedLines = { deleted: number; added: number };

export class GitError extends Error {}

const run = promisify(execFile);

const NOT_FOUND = 1;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

async function git(checkoutFolder: string, args: string[]): Promise<string | null> {
  try {
    const options = { cwd: checkoutFolder, maxBuffer: MAX_OUTPUT_BYTES };
    return (await run("git", args, options)).stdout;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    if ("code" in error && error.code === NOT_FOUND) return null;
    const stderr = "stderr" in error ? String(error.stderr).trim() : "";
    throw new GitError(stderr || error.message, { cause: error });
  }
}

const objectAt = async (checkoutFolder: string, revision: string): Promise<string | null> => {
  const args = ["rev-parse", "--verify", "--quiet", "--end-of-options", revision];
  return (await git(checkoutFolder, args))?.trim() ?? null;
};

export async function ancestorOfHead(
  checkoutFolder: string,
  commit: string,
): Promise<string | null> {
  const found = await objectAt(checkoutFolder, `${commit}^{commit}`);
  if (found === null) return null;
  const isAncestor = await git(checkoutFolder, ["merge-base", "--is-ancestor", found, "HEAD"]);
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
  const settings = ["--numstat", "--text", "--no-ext-diff", "--no-textconv", "--no-renames"];
  const pathspec = `:(top,literal)${path}`;
  const numstat = await git(checkoutFolder, ["diff", ...settings, commit, "HEAD", "--", pathspec]);
  const files = (numstat ?? "").split("\n").filter(Boolean);
  return files.reduce(
    (total, file) => {
      const [added, deleted] = file.split("\t");
      return { deleted: total.deleted + Number(deleted), added: total.added + Number(added) };
    },
    { deleted: 0, added: 0 },
  );
}
