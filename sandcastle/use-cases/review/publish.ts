import { fail } from "node:assert/strict";
import type { ReviewVerdict } from "../../review-report.ts";
import type { PreparedReview } from "./prepare.ts";

export type ReviewAgentRun =
  | { result: "answered"; answer: string; head: string; uncommittedChanges: boolean }
  | { result: "failed"; error: string };

export type ReviewPublicationRequest = {
  review: PreparedReview;
  agent: ReviewAgentRun;
  mode: "dry-run" | "post";
  runUrl: string | null;
};

export type ReviewPublicationDependencies = {
  github: typeof fetch;
  checkout: string;
  home: string;
};

export type PublishedReviewPart = "fixes" | "comment" | "label";

export type ReviewPublicationFailure =
  | { reason: "claude-failed"; error: string }
  | { reason: "invalid-report"; errors: readonly string[] }
  | { reason: "protected-changes"; paths: readonly string[]; settings: readonly string[] }
  | { reason: "uncommitted-changes" | "branch-moved" | "pr-closed" }
  | { reason: "github-failed"; error: string; published: readonly PublishedReviewPart[] };

export type ReviewPublication =
  | { result: "published" | "previewed"; verdict: ReviewVerdict; comment: string }
  | { result: "failed"; failure: ReviewPublicationFailure };

export type PublishReview = (
  request: ReviewPublicationRequest,
  dependencies: ReviewPublicationDependencies,
) => Promise<ReviewPublication>;

const notImplemented = (): never => fail("not implemented");

export const publishReview: PublishReview = notImplemented;
