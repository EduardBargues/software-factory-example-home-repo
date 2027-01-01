import { GithubError } from "../../adapters/github/client.ts";
import { createBranchWithOnly, readFileOn, replaceFileOn } from "../../adapters/github/files.ts";
import { readGradingOf } from "../../adapters/github/gradings.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { BASELINE } from "./check.ts";
import { baselineIn, gradingOf } from "./grading.ts";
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
    if (grading.result !== "graded" || !grading.files?.length) {
      return { result: "unchanged", reason: "the grading scored no whole file" };
    }
    const file = { repo: pr.repo, ...BASELINE };
    const stored = await readFileOn(file, github);
    const scores = Object.fromEntries(
      grading.files.map(({ file, caught, total }) => [file, { caught, total }]),
    );
    const merged = { ...(stored ? baselineIn(stored.text) : {}), ...scores };
    const sorted = Object.fromEntries(
      Object.entries(merged).toSorted(([a], [b]) => a.localeCompare(b)),
    );
    const text = `${JSON.stringify({ files: sorted }, null, 2)}\n`;
    const message = `Mutation baseline after #${pr.number}`;
    if (stored) await replaceFileOn(file, { text, sha: stored.sha }, message, github);
    else await createBranchWithOnly(file, text, message, github);
    return { result: "raised", files: Object.keys(scores) };
  } catch (error) {
    if (error instanceof GithubError) return { result: "failed", error: error.message };
    throw error;
  }
};
