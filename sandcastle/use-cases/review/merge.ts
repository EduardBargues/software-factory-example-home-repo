import { GithubError } from "../../adapters/github/client.ts";
import { commentOn } from "../../adapters/github/comments.ts";
import { filesOf, readPull, squashMerge } from "../../adapters/github/pulls.ts";
import { protectedOf } from "./protected-paths.ts";
import { readCiGrading } from "./ci-grading.ts";
import { CHECK_FAILED, blockBeforeCi, decideMerge } from "./merge-decision.ts";
import type { MergeDecision } from "./merge-decision.ts";
import type { MergeStepRequest } from "./merge-request.ts";
import { settledChecks } from "./required-checks.ts";
import { labelFactoryMerge } from "./merge-labels.ts";
import { explorationOf } from "./ticket-exploration.ts";

export type MergeStepDependencies = {
  github: typeof fetch;
  wait: (ms: number) => Promise<void>;
  print: (text: string) => void;
};

export type MergeStepEnd = {
  outcome: "merged" | "left" | "failure";
  detail: string;
  posted: boolean;
};

const NEW_PUSH = "a new push came after the review";

async function settle(
  { pr, head, verdict, ticket }: MergeStepRequest,
  dependencies: MergeStepDependencies,
): Promise<MergeDecision> {
  const { github } = dependencies;
  const pull = await readPull(pr, github);
  if (!pull?.open) return { merge: false, reason: "the PR is no longer open" };
  if (pull.headCommit !== head) return { merge: false, reason: NEW_PUSH };
  const { door, blastRadius } = await explorationOf(ticket, pull.body, github);
  const protectedPaths = protectedOf(await filesOf(pr, github));
  const beforeCi = { verdict, door, blastRadius, protectedPaths };
  const early = blockBeforeCi(beforeCi);
  if (early) return { merge: false, reason: early };
  const { checks, failed } = await settledChecks(pr.repo, head, dependencies);
  const grading = await readCiGrading({ repo: pr.repo, commit: head }, github);
  const decision = decideMerge({ ...beforeCi, grading, checks });
  if (decision.reason !== CHECK_FAILED) return decision;
  return { merge: false, reason: `${CHECK_FAILED}: ${failed.join(", ")}` };
}

const MERGE_REFUSED = [405, 409, 422];

async function mergeOrRefusal(
  { pr, head }: MergeStepRequest,
  github: typeof fetch,
): Promise<string | null> {
  try {
    await squashMerge(pr, head, github);
    return null;
  } catch (error) {
    if (!(error instanceof GithubError && MERGE_REFUSED.includes(error.status ?? 0))) throw error;
    if (error.status === 409) return NEW_PUSH;
    return `GitHub refused the merge: ${error.failure.reason}`;
  }
}

const commentFor = (merged: boolean, reason: string): string =>
  merged
    ? `## Factory merge\n\nMerged: ${reason}.`
    : `## Factory merge\n\nNot merged: ${reason}. The PR stays as review left it, for a human.`;

export async function runMergeStep(
  request: MergeStepRequest,
  dependencies: MergeStepDependencies,
): Promise<MergeStepEnd> {
  const { github, print } = dependencies;
  let posted = false;
  try {
    const settled = await settle(request, dependencies);
    const refusal = settled.merge ? await mergeOrRefusal(request, github) : settled.reason;
    const merged = refusal === null;
    posted = merged;
    const reason = refusal ?? settled.reason;
    if (merged) await labelFactoryMerge(request.pr, github, print);
    await commentOn(request.pr, commentFor(merged, reason), github);
    posted = true;
    print(reason);
    return { outcome: merged ? "merged" : "left", detail: reason, posted };
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    const detail = `the merge step failed: ${error.failure.reason}`;
    print(detail);
    return { outcome: "failure", detail, posted };
  }
}
