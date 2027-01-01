import { GithubError } from "../../adapters/github/client.ts";
import { createBranchWithOnly, readFileOn, replaceFileOn } from "../../adapters/github/files.ts";
import { readGradingOf } from "./ci-grading.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { BASELINE } from "./check.ts";
import { baselineIn, gradingOf } from "./grading.ts";
import type { Score } from "./grading.ts";
import type { TestGapsDependencies } from "./check.ts";

export type BaselineRaise =
  | { result: "raised"; files: string[] }
  | { result: "unchanged"; reason: string }
  | { result: "refused"; reason: "pr-not-found" | "not-merged" }
  | { result: "failed"; error: string };

export type RaiseMutationBaseline = (
  pr: PullRef,
  dependencies: TestGapsDependencies,
) => Promise<BaselineRaise>;

export const raiseMutationBaseline: RaiseMutationBaseline = async (pr, { github }) => {
  try {
    const pull = await readPull(pr, github);
    if (!pull) return { result: "refused", reason: "pr-not-found" };
    if (!pull.merged) return { result: "refused", reason: "not-merged" };
    const found = await readGradingOf({ repo: pr.repo, commit: pull.headCommit }, github);
    if ("missing" in found) return { result: "unchanged", reason: found.missing };
    const grading = gradingOf(pull.headCommit, found.text);
    if (grading.result !== "graded") return { result: "unchanged", reason: grading.reason };
    if (!grading.files?.length) {
      return { result: "unchanged", reason: "the grading scored no whole file" };
    }
    const scores = Object.fromEntries(
      grading.files.map(({ file, caught, total }) => [file, { caught, total }]),
    );
    const message = `Mutation baseline after #${pr.number}`;
    await writeAgainAfterALostRace(() => writeBaseline(pr.repo, scores, message, github));
    return { result: "raised", files: Object.keys(scores) };
  } catch (error) {
    if (error instanceof GithubError || error instanceof UnreadableBaseline) {
      return { result: "failed", error: error.message };
    }
    throw error;
  }
};

const LOST_A_RACE = [409, 422];

async function writeAgainAfterALostRace(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (error) {
    if (!(error instanceof GithubError && LOST_A_RACE.includes(error.status ?? 0))) throw error;
    await write();
  }
}

async function writeBaseline(
  repo: string,
  scores: Record<string, Score>,
  message: string,
  github: typeof fetch,
): Promise<void> {
  const file = { repo, ...BASELINE };
  const stored = await readFileOn(file, github);
  const before = stored ? baselineIn(stored.text) : {};
  if (!before) throw new UnreadableBaseline();
  const merged = Object.entries({ ...before, ...scores });
  const files = Object.fromEntries(merged.toSorted(([a], [b]) => (a < b ? -1 : 1)));
  const text = `${JSON.stringify({ files }, null, 2)}\n`;
  if (stored) await replaceFileOn(file, { text, sha: stored.sha }, message, github);
  else await createBranchWithOnly(file, text, message, github);
}

class UnreadableBaseline extends Error {
  constructor() {
    super(`${BASELINE.path} on ${BASELINE.branch} can't be read, so it was left as it is`);
  }
}
