import { GithubError } from "../../adapters/github/client.ts";
import { commentOn, commentsOn, rewriteComment } from "../../adapters/github/comments.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { MARKER, gradedComment, ungradedComment } from "./comment.ts";
import { judged, verdictOn } from "./gap-verdict.ts";
import { gradingOf } from "./grading.ts";
import type { Score } from "./grading.ts";
import { judgedFiles } from "./lowered-files.ts";
import { reasonsIn } from "./reasons.ts";

export type GapLocation = { file: string; line: number };

export type LoweredFile = { file: string; baseline: Score; score: Score };

export type GradedPr = { repo: string; number: number; commit: string; grading: string | null };

export type TestGapsDependencies = { github: typeof fetch };

export type TestGapsCheck =
  | { result: "passed"; because: "no-gaps" | "all-answered" | "nothing-to-grade" | "skipped" }
  | { result: "blocked"; unanswered: GapLocation[]; lowered?: LoweredFile[] }
  | { result: "too-big"; reason: string }
  | { result: "refused"; reason: "pr-not-found" }
  | { result: "failed"; error: string };

export type CheckTestGaps = (
  pr: GradedPr,
  dependencies: TestGapsDependencies,
) => Promise<TestGapsCheck>;

export const checkTestGaps: CheckTestGaps = async (pr, { github }) => {
  try {
    const pull = await readPull(pr, github);
    if (!pull) return { result: "refused", reason: "pr-not-found" };
    const grading = gradingOf(pr.commit, pr.grading);
    if (grading.result !== "graded") {
      await showOn(pr, ungradedComment(grading), github);
      if (grading.result === "too-big") return { result: "too-big", reason: grading.reason };
      return { result: "passed", because: grading.result };
    }
    const reasons = reasonsIn(pull.body);
    const gaps = judged(grading.gaps, reasons);
    const files = grading.files
      ? await judgedFiles(pr.repo, grading.files, gaps, reasons, github)
      : [];
    await showOn(pr, gradedComment(grading, gaps, files), github);
    return verdictOn(gaps, files);
  } catch (error) {
    if (error instanceof GithubError) return { result: "failed", error: error.message };
    throw error;
  }
};

async function showOn(pr: PullRef, body: string, github: typeof fetch): Promise<void> {
  try {
    const comments = await commentsOn(pr, github);
    const earlier = comments.find((comment) => comment.byBot && comment.body.startsWith(MARKER));
    if (earlier) await rewriteComment(pr.repo, earlier.id, body, github);
    else await commentOn(pr, body, github);
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
  }
}
