import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

const GITHUB_REPO = /^[^/]*(?:\/\/[^/]*)?github[^/]*[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/i;

export async function originRepoOf(checkoutFolder: string): Promise<string | undefined> {
  const args = ["-C", checkoutFolder, "remote", "get-url", "origin"];
  const url = await run("git", args).then(
    ({ stdout }) => stdout.trim(),
    () => "",
  );
  return GITHUB_REPO.exec(url)?.[1];
}
