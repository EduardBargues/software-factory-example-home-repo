import { fail } from "node:assert/strict";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";

export type PullRequestRef = { repo: string; number: number };

export type ReviewRunner = "local" | "cloud";

export type ReviewPreparationRequest = { pr: PullRequestRef; runner: ReviewRunner };

export type ReviewPreparationDependencies = {
  github: typeof fetch;
  checkout: string;
  supportedRepos: readonly [string, ...string[]];
};

export type PreparedReview = { pr: PullRequestRef; head: string; runner: ReviewRunner };

export type ReviewAgentRequest = ClaudeSettings & { prompt: string; jsonSchema: string };

export type ReviewRefusal =
  | { reason: "unsupported-repo"; supported: readonly string[] }
  | { reason: "pr-not-found" | "pr-closed" | "pr-from-fork" | "owned-by-local-factory" };

export type ReviewPreparationFailure = { reason: "github-failed"; error: string };

export type ReviewPreparation =
  | { result: "prepared"; review: PreparedReview; agent: ReviewAgentRequest }
  | { result: "refused"; refusal: ReviewRefusal }
  | { result: "failed"; failure: ReviewPreparationFailure };

export type PrepareReview = (
  request: ReviewPreparationRequest,
  dependencies: ReviewPreparationDependencies,
) => Promise<ReviewPreparation>;

const notImplemented = (): never => fail("not implemented");

export const prepareReview: PrepareReview = notImplemented;
