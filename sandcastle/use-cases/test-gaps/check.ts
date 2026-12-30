import { GithubError } from "../../adapters/github/client.ts";
import { commentOn, commentsOn, rewriteComment } from "../../adapters/github/comments.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { MARKER, gradedComment, ungradedComment } from "./comment.ts";
import type { JudgedGap } from "./comment.ts";
import { gradingOf } from "./grading.ts";
import type { Gap } from "./grading.ts";
import { reasonsIn } from "./reasons.ts";
import type { Reason } from "./reasons.ts";

export type GapLocation = { file: string; line: number };

export type GradedPr = { repo: string; number: number; commit: string; grading: string | null };

export type TestGapsDependencies = { github: typeof fetch };

export type TestGapsCheck =
  | { result: "passed"; because: "no-gaps" | "all-answered" | "nothing-to-grade" | "skipped" }
  | { result: "blocked"; unanswered: GapLocation[] }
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
    const gaps = judged(grading.gaps, reasonsIn(pull.body));
    await showOn(pr, gradedComment(grading, gaps), github);
    return verdictOn(gaps);
  } catch (error) {
    if (error instanceof GithubError) return { result: "failed", error: error.message };
    throw error;
  }
};

const judged = (gaps: Gap[], reasons: Reason[]): JudgedGap[] =>
  gaps.map((gap) => ({
    ...gap,
    reason: reasons.find(
      ({ file, from, to }) => file === gap.file && from <= gap.line && gap.line <= to,
    )?.text,
  }));

function verdictOn(gaps: JudgedGap[]): TestGapsCheck {
  if (gaps.length === 0) return { result: "passed", because: "no-gaps" };
  const unanswered = gaps
    .filter(({ reason }) => reason === undefined)
    .map(({ file, line }): [string, GapLocation] => [`${file}:${line}`, { file, line }]);
  if (unanswered.length === 0) return { result: "passed", because: "all-answered" };
  return { result: "blocked", unanswered: [...new Map(unanswered).values()] };
}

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
