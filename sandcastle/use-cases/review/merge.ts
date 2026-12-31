import { checkRunsOf } from "../../adapters/github/actions.ts";
import { GithubError } from "../../adapters/github/client.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import { commentOn, commentsOn } from "../../adapters/github/comments.ts";
import type { Comment } from "../../adapters/github/comments.ts";
import { filesOf, readPull, squashMerge } from "../../adapters/github/pulls.ts";
import { protectedOf } from "./protected-paths.ts";
import { readCiGrading } from "./ci-grading.ts";
import { CHECKS_WAIT_MINUTES, blockBeforeCi, decideMerge } from "./merge-decision.ts";
import type { Door, MergeDecision, RequiredChecks } from "./merge-decision.ts";
import type { MergeStepRequest } from "./merge-request.ts";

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

const REQUIRED_CHECKS: readonly string[] = ["brakes", "tests / gaps"];
const PASSING: readonly (string | null)[] = ["success", "neutral", "skipped"];
const POLL_MS = 60_000;
const POLLS = CHECKS_WAIT_MINUTES;

const UNAPPROVED: Door = { type: "one-way", approved: false };
const EXPLORE_DOOR = /^## Door\r?\n\*\*(one-way|two-way)\*\*/m;
const EXPLORE_VERDICT = /^VERDICT: (easy-call|needs-a-human|blocked)\b/m;
const NOT_APPROVED = /^\*\*Door:\*\*.*\bnot approved\b/im;

const FACTORY_BOT = "github-actions[bot]";
const TRUSTED_ASSOCIATIONS: readonly string[] = ["OWNER", "MEMBER", "COLLABORATOR"];

const NEW_PUSH = "a new push came after the review";

type ChecksState = { checks: RequiredChecks; failed: string[] };

const isTrusted = ({ byBot, author, association }: Comment): boolean =>
  (byBot && author === FACTORY_BOT) || TRUSTED_ASSOCIATIONS.includes(association);

const isExploreReport = ({ body }: Comment): boolean =>
  EXPLORE_DOOR.test(body) && EXPLORE_VERDICT.test(body);

async function doorOf(ticket: IssueRef | null, body: string, github: typeof fetch): Promise<Door> {
  if (!ticket) return UNAPPROVED;
  const comments = await commentsOn(ticket, github);
  const explored = comments.filter((c) => isTrusted(c) && isExploreReport(c)).at(-1)?.body;
  if (!explored) return UNAPPROVED;
  if (EXPLORE_DOOR.exec(explored)?.[1] === "two-way") return { type: "two-way" };
  const easyCall = EXPLORE_VERDICT.exec(explored)?.[1] === "easy-call";
  return { type: "one-way", approved: easyCall && !NOT_APPROVED.test(body) };
}

async function checksOf(repo: string, head: string, github: typeof fetch): Promise<ChecksState> {
  const runs = (await checkRunsOf(repo, head, github)).toSorted((a, b) => b.id - a.id);
  const latest = REQUIRED_CHECKS.map((name) => ({ name, run: runs.find((r) => r.name === name) }));
  const failed = latest
    .filter(({ run }) => run?.finished && !PASSING.includes(run.conclusion))
    .map(({ name }) => name);
  if (failed.length > 0) return { checks: "failed", failed };
  const pending = latest.some(({ run }) => !run?.finished);
  return { checks: pending ? "pending" : "passed", failed };
}

async function settledChecks(
  repo: string,
  head: string,
  { github, wait }: MergeStepDependencies,
): Promise<ChecksState> {
  let state = await checksOf(repo, head, github);
  for (let poll = 0; poll < POLLS && state.checks === "pending"; poll++) {
    await wait(POLL_MS);
    state = await checksOf(repo, head, github);
  }
  return state;
}

async function settle(
  { pr, head, verdict, ticket }: MergeStepRequest,
  dependencies: MergeStepDependencies,
): Promise<MergeDecision> {
  const { github } = dependencies;
  const pull = await readPull(pr, github);
  if (!pull?.open) return { merge: false, reason: "the PR is no longer open" };
  if (pull.headCommit !== head) return { merge: false, reason: NEW_PUSH };
  const door = await doorOf(ticket, pull.body, github);
  const protectedPaths = protectedOf(await filesOf(pr, github));
  const early = blockBeforeCi({ verdict, door, protectedPaths });
  if (early) return { merge: false, reason: early };
  const { checks, failed } = await settledChecks(pr.repo, head, dependencies);
  const grading = await readCiGrading({ repo: pr.repo, commit: head }, github);
  const decision = decideMerge({ verdict, door, protectedPaths, grading, checks });
  const onlyChecks = decideMerge({ verdict, door, protectedPaths, grading, checks: "passed" });
  if (checks === "failed" && onlyChecks.merge) {
    return { merge: false, reason: `${decision.reason}: ${failed.join(", ")}` };
  }
  return decision;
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
