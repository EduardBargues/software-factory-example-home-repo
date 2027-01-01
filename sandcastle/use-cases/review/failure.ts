import { GitError } from "../../adapters/git/git.ts";
import { GithubError } from "../../adapters/github/client.ts";
import { codeList } from "./report-core.ts";

export type PublishedPart = "fixes" | "comment" | "label";

export type ReviewFailure = { reason: string; note: string | null };

export class ReviewStopped extends Error {
  readonly note: string | null;

  constructor(reason: string, note: string | null) {
    super(reason);
    this.note = note;
  }
}

const notPosted = (why: string): string =>
  `The review run failed before posting a review: ${why}. The PR was left as it is.`;

export const agentFailed = (error: string): ReviewStopped =>
  new ReviewStopped(`the agent failed: ${error}`, notPosted("the agent failed"));

export const sandboxNotPrepared = (error: string): ReviewStopped =>
  new ReviewStopped(
    `can't prepare the sandbox: ${error}`,
    notPosted("the sandbox could not be prepared"),
  );

export const leftUncommitted = (place: string): ReviewStopped =>
  new ReviewStopped(
    `the agent left uncommitted changes in ${place}, and every fix must be committed through the brakes`,
    notPosted("the agent left uncommitted changes"),
  );

export const checkBroke = (check: string, error: string): ReviewStopped =>
  new ReviewStopped(
    `the ${check} check could not run, so nothing was pushed: ${error}`,
    notPosted(`the ${check} check could not run`),
  );

export const changedProtected = (paths: string[], settings: string[]): ReviewStopped =>
  new ReviewStopped(
    [
      paths.length > 0 && `the agent's commits touch protected paths: ${paths.join(", ")}`,
      settings.length > 0 &&
        `the agent's commits change brake settings in pyproject.toml: ${settings.join(", ")}`,
    ]
      .filter(Boolean)
      .join("; "),
    [
      "The review run refused to push its fixes.",
      paths.length > 0 && `They touch protected paths: ${codeList(paths)}.`,
      settings.length > 0 &&
        `They change brake settings in \`pyproject.toml\`: ${codeList(settings)}.`,
      "The PR was left as it is.",
    ]
      .filter(Boolean)
      .join(" "),
  );

export const invalidReport = (errors: string[]): ReviewStopped =>
  new ReviewStopped(
    `invalid report: ${errors.join("; ")}`,
    notPosted("the agent's report is invalid"),
  );

export const branchMoved = (): ReviewStopped =>
  new ReviewStopped(
    "the PR got new commits during the review, so the review is out of date",
    notPosted("the PR got new commits meanwhile, so it needs another review"),
  );

export const checksCrashed = (): ReviewStopped =>
  new ReviewStopped(
    "the checks of the agent's work crashed, so nothing was pushed: see their step's log",
    notPosted("the checks of the agent's work crashed"),
  );

export const crashNote = (published: readonly PublishedPart[]): string =>
  noteAfter(published, "the review's own code");

export const prClosed = (): ReviewStopped =>
  new ReviewStopped("the PR was closed during the review", null);

const NAMES: Record<PublishedPart, string> = {
  fixes: "the fixes",
  comment: "the review comment",
  label: "the label",
};

function noteAfter(published: readonly PublishedPart[], what: string): string {
  if (published.includes("comment")) {
    return "The review is posted above, but setting the PR's label or draft/ready state failed, so check them by hand.";
  }
  if (published.includes("fixes")) {
    return "The review's fixes are pushed, but posting the review failed, so the PR has no review.";
  }
  return notPosted(`${what} failed and nothing was published`);
}

export function expectedFailureOf(
  error: unknown,
  published: readonly PublishedPart[],
): ReviewFailure | undefined {
  if (error instanceof ReviewStopped) return { reason: error.message, note: error.note };
  if (!(error instanceof GithubError || error instanceof GitError)) return undefined;
  const what = error instanceof GitError ? "git" : "GitHub";
  const names = published.map((part) => NAMES[part]).join(", ");
  return {
    reason: `${what} failed: ${error.message}; already published: ${names || "nothing"}`,
    note: noteAfter(published, what),
  };
}
