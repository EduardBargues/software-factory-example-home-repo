import { GithubError } from "../../adapters/github/client.ts";

export class ExploreStopped extends Error {
  readonly result: "refused" | "failed";
  readonly posted: boolean;

  constructor(result: "refused" | "failed", reason: string, { posted } = { posted: false }) {
    super(reason);
    this.result = result;
    this.posted = posted;
  }
}

export async function reading<T>(what: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    throw new ExploreStopped("failed", `can't read ${what}: ${error.failure.reason}`);
  }
}
