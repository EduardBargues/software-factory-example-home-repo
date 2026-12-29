import { commitAt, pushTo, uncommittedFiles } from "../../adapters/git.ts";
import { GithubError } from "../../adapters/github/client.ts";
import { commentOn } from "../../adapters/github/comments.ts";
import { addLabels, removeLabel } from "../../adapters/github/issues.ts";
import { readPull, setDraftState } from "../../adapters/github/pulls.ts";
import type { Pull } from "../../adapters/github/pulls.ts";
import { checkPush } from "../../adapters/push-checks.ts";
import type { PushCheck } from "../../adapters/push-checks.ts";
import { leakErrors, plainLine } from "../../report-core.ts";
import { readCiGrading } from "./ci-grading.ts";
import {
  agentFailed,
  branchMoved,
  changedProtected,
  checkBroke,
  failureOf,
  invalidReport,
  leftUncommitted,
  prClosed,
} from "./failure.ts";
import type { PublishedPart } from "./failure.ts";
import type { PreparedReview } from "./prepare.ts";
import { checkReviewReport } from "./report.ts";
import type { ReviewVerdict } from "./report.ts";

export type ReviewAgentRun =
  | { result: "answered"; answer: string }
  | { result: "failed"; error: string };

export type ReviewPublicationRequest = {
  review: PreparedReview;
  agent: ReviewAgentRun;
  runUrl: string;
};

export type ReviewPublicationDependencies = {
  github: typeof fetch;
  print: (text: string) => void;
  checkout: string;
  home: string;
};

export type ReviewEnd = {
  outcome: "review-ready" | "review-blocked" | "failure";
  detail: string;
  posted: boolean;
};

export type AgentWork = { answer: string; head: string };

type Judged = { pull: Pull; verdict: ReviewVerdict; report: string; hasFixes: boolean };

type Wording = { brakesRanIn: string; signature: string; runLog: string };

export type ReviewPreview = { pull: Pull; verdict: ReviewVerdict; comment: string };

export type ReviewToFinish = {
  review: PreparedReview;
  work: () => Promise<AgentWork>;
  willPost: boolean;
  wording: Wording;
  preview: (review: ReviewPreview) => void;
};

export type FinishedReview =
  | { result: "reviewed"; verdict: ReviewVerdict; end: ReviewEnd }
  | { result: "failed"; reason: string; end: ReviewEnd };

const CHANGES_REQUIRED = "review:changes-required";

async function refusedBy(
  check: PushCheck,
  checkout: string,
  commits: { base: string; head: string },
): Promise<string[]> {
  const checked = await checkPush(check, checkout, commits);
  if (checked.kind === "broken") throw checkBroke(check, checked.error);
  return checked.refused;
}

async function judge(
  { pr, head: base }: PreparedReview,
  { answer, head }: AgentWork,
  { github, checkout, home }: ReviewPublicationDependencies,
): Promise<Judged> {
  const hasFixes = head !== base;
  if (hasFixes) {
    const paths = await refusedBy("protected-paths", checkout, { base, head });
    const settings = await refusedBy("brake-settings", checkout, { base, head });
    if (paths.length + settings.length > 0) throw changedProtected(paths, settings);
  }
  const grading = await readCiGrading({ repo: pr.repo, commit: base }, github);
  const paths = { repoRoot: checkout, home };
  const report = checkReviewReport(answer, { hasFixes, grading }, paths);
  if (report.kind === "invalid") throw invalidReport(report.errors);
  const pull = await readPull(pr, github);
  if (!pull?.open) throw prClosed();
  if (pull.headCommit !== base) throw branchMoved();
  return { pull, verdict: report.verdict, report: report.body, hasFixes };
}

const commentFor = (
  { verdict, report, hasFixes }: Judged,
  { brakesRanIn, signature }: Wording,
): string => {
  const fixes = hasFixes
    ? `Fixes are committed on the branch and went through the pre-commit brakes${brakesRanIn}.`
    : "No fixes were needed.";
  const next =
    verdict === "changes-required"
      ? "Changes are required, so the PR stays draft for a human."
      : "Marking ready for human review.";
  return `## Automated review (agent:review)\n\n${report}\n\n---\n${fixes} ${next}\n${signature}`;
};

async function settle(
  { pr }: PreparedReview,
  { pull, verdict }: Judged,
  published: PublishedPart[],
  github: typeof fetch,
): Promise<void> {
  const isLabelled = pull.labels.includes(CHANGES_REQUIRED);
  if (verdict === "changes-required") {
    await addLabels(pr, [CHANGES_REQUIRED], github);
    published.push("label");
    if (!pull.draft) await setDraftState(pull, "draft", github);
    return;
  }
  if (isLabelled) {
    await removeLabel(pr, CHANGES_REQUIRED, github);
    published.push("label");
  }
  if (pull.draft) await setDraftState(pull, "ready", github);
}

async function leaveNote(
  { pr }: PreparedReview,
  note: string,
  github: typeof fetch,
): Promise<void> {
  try {
    await commentOn(pr, note, github);
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
  }
}

export async function finishReview(
  { review, work, willPost, wording, preview }: ReviewToFinish,
  dependencies: ReviewPublicationDependencies,
): Promise<FinishedReview> {
  const { github, checkout } = dependencies;
  const published: PublishedPart[] = [];
  try {
    const done = await work();
    const judged = await judge(review, done, dependencies);
    const { pull, verdict, hasFixes } = judged;
    const comment = commentFor(judged, wording);
    preview({ pull, verdict, comment });
    if (willPost) {
      if (hasFixes) {
        await pushTo(checkout, pull.branch, done.head);
        published.push("fixes");
      }
      await commentOn(review.pr, comment, github);
      published.push("comment");
      await settle(review, judged, published, github);
    }
    const outcome = verdict === "changes-required" ? "review-blocked" : "review-ready";
    return { result: "reviewed", verdict, end: { outcome, detail: verdict, posted: willPost } };
  } catch (error) {
    const { reason, note } = failureOf(error, published);
    if (willPost && note) await leaveNote(review, `_${note} ${wording.runLog}_`, github);
    const posted = published.length > 0;
    return {
      result: "failed",
      reason,
      end: { outcome: "failure", detail: plainLine(reason), posted },
    };
  }
}

export async function publishReview(
  { review, agent, runUrl }: ReviewPublicationRequest,
  dependencies: ReviewPublicationDependencies,
): Promise<ReviewEnd> {
  const { checkout, home, print } = dependencies;
  const work = async (): Promise<AgentWork> => {
    if (agent.result === "failed") throw agentFailed(agent.error);
    const files = await uncommittedFiles(checkout);
    if (files.length > 0) throw leftUncommitted(`the checkout (${files.join(", ")})`);
    return { answer: agent.answer, head: await commitAt(checkout, "HEAD") };
  };
  const finished = await finishReview(
    {
      review,
      work,
      willPost: true,
      wording: { brakesRanIn: "", signature: "", runLog: `See the [run log](${runUrl}).` },
      preview: () => {},
    },
    dependencies,
  );
  const { end } = finished;
  if (finished.result === "reviewed") return end;
  print(end.detail);
  const isUnsafe = leakErrors(end.detail, { repoRoot: checkout, home }).length > 0;
  return isUnsafe ? { ...end, detail: "the review failed: see the run log" } : end;
}
