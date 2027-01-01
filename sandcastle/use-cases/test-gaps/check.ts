import { GithubError } from "../../adapters/github/client.ts";
import { commentOn, commentsOn, rewriteComment } from "../../adapters/github/comments.ts";
import { readFileOn } from "../../adapters/github/files.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { MARKER, gradedComment, ungradedComment } from "./comment.ts";
import type { JudgedFile, JudgedGap } from "./comment.ts";
import { baselineIn, gradingOf } from "./grading.ts";
import type { FileGrade, Gap, Score } from "./grading.ts";
import { reasonsIn } from "./reasons.ts";
import type { Reason } from "./reasons.ts";

export type GapLocation = { file: string; line: number };

export type LoweredFile = { file: string; baseline: Score; score: Score };

export const BASELINE = { branch: "mutation-baseline", path: "mutation-baseline.json" };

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

const judged = (gaps: Gap[], reasons: Reason[]): JudgedGap[] =>
  gaps.map((gap) => ({
    ...gap,
    reason: reasons.find(
      ({ file, from, to, whole }) =>
        !whole && file === gap.file && from <= gap.line && gap.line <= to,
    )?.text,
  }));

async function judgedFiles(
  repo: string,
  files: FileGrade[],
  gaps: JudgedGap[],
  reasons: Reason[],
  github: typeof fetch,
): Promise<JudgedFile[]> {
  const stored = await readFileOn({ repo, ...BASELINE }, github);
  const baseline = (stored && baselineIn(stored.text)) ?? {};
  return files.flatMap(({ file, caught, total }) => {
    const before = baseline[file];
    const answered = gaps.filter((gap) => gap.file === file && gap.reason !== undefined).length;
    const score = { caught, total: total - answered };
    if (!before || !isBelow(score, before)) return [];
    const reason = reasons.find((found) => found.whole && found.file === file)?.text;
    return [{ file, baseline: before, score, reason }];
  });
}

const shareOf = ({ caught, total }: Score): number => (total === 0 ? 1 : caught / total);

const isBelow = (score: Score, baseline: Score): boolean => shareOf(score) < shareOf(baseline);

function verdictOn(gaps: JudgedGap[], files: JudgedFile[]): TestGapsCheck {
  if (gaps.length === 0 && files.length === 0) return { result: "passed", because: "no-gaps" };
  const unanswered = gaps
    .filter(({ reason }) => reason === undefined)
    .map(({ file, line }): [string, GapLocation] => [`${file}:${line}`, { file, line }]);
  const lowered = files
    .filter(({ reason }) => reason === undefined)
    .map(({ file, baseline, score }) => ({ file, baseline, score }));
  if (unanswered.length === 0 && lowered.length === 0) {
    return { result: "passed", because: "all-answered" };
  }
  return {
    result: "blocked",
    unanswered: [...new Map(unanswered).values()],
    ...(lowered.length > 0 ? { lowered } : {}),
  };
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
