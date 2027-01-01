import { git, gitOrNo } from "./run.ts";

export type ChangedLines = { deleted: number; added: number };

const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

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
