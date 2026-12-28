import { gh, ghErrorOf, readUntilAnswered } from "./client.ts";

const REPO_VIEW = ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"];

export const repoOfCheckout = (checkout: string): Promise<string> =>
  readUntilAnswered(async () => {
    try {
      return (await gh("gh", REPO_VIEW, { cwd: checkout })).stdout.trim();
    } catch (error) {
      throw ghErrorOf(error);
    }
  });
