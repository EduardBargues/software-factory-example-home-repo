import { GitError } from "../../adapters/git.ts";
import { GithubError } from "../../adapters/github/client.ts";

type Published = { posted: boolean; pullRequest: string | null };

export class ImplementStopped extends Error {
  readonly result: "refused" | "failed";
  readonly summary: string;
  readonly published: Published;

  constructor(
    result: "refused" | "failed",
    reason: string,
    {
      summary = reason,
      published = { posted: false, pullRequest: null },
    }: { summary?: string; published?: Published } = {},
  ) {
    super(reason);
    this.result = result;
    this.summary = summary;
    this.published = published;
  }
}

const reasonOf = (error: unknown): string | undefined => {
  if (error instanceof GitError) return error.message;
  if (!(error instanceof GithubError)) return undefined;
  const { outcome, reason } = error.failure;
  return outcome === "unknown" ? `${reason} (it may have worked anyway)` : reason;
};

export async function reading<T>(what: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    if (!(error instanceof GithubError || error instanceof GitError)) throw error;
    const reason = error instanceof GithubError ? error.failure.reason : error.message;
    const summary = `can't read ${what}`;
    throw new ImplementStopped("failed", `${summary}: ${reason}`, { summary });
  }
}

export async function publishing<T>(
  does: string,
  { done, pullRequest }: { done: readonly string[]; pullRequest: string | null },
  send: () => Promise<T>,
): Promise<T> {
  try {
    return await send();
  } catch (error) {
    const reason = reasonOf(error);
    if (reason === undefined) throw error;
    const summary = `can't ${does}`;
    throw new ImplementStopped(
      "failed",
      `${summary}: ${reason}; already done: ${done.join(", ") || "nothing"}`,
      { summary, published: { posted: done.length > 0, pullRequest } },
    );
  }
}
