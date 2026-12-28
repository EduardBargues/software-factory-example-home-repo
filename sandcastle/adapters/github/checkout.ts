import { gh } from "./client.ts";

export async function repoOfCheckout(folder: string): Promise<string> {
  const args = ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"];
  const { stdout } = await gh("gh", args, { cwd: folder });
  return stdout.trim();
}
