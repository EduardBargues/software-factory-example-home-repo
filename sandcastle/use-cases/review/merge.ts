import { GithubError } from "../../adapters/github/client.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import { commentOn, commentsOn } from "../../adapters/github/comments.ts";
import type { Comment } from "../../adapters/github/comments.ts";
import { filesOf, readPull } from "../../adapters/github/pulls.ts";
import { protectedOf } from "./protected-paths.ts";
import { blockBeforeCi } from "./merge-decision.ts";
import type { Door } from "./merge-decision.ts";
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

const UNAPPROVED: Door = { type: "one-way", approved: false };
const EXPLORE_DOOR = /^## Door\r?\n\*\*(one-way|two-way)\*\*/m;
const EXPLORE_VERDICT = /^VERDICT: (easy-call|needs-a-human|blocked)\b/m;
const NOT_APPROVED = /^\*\*Door:\*\*.*\bnot approved\b/im;

const FACTORY_BOT = "github-actions[bot]";
const TRUSTED_ASSOCIATIONS: readonly string[] = ["OWNER", "MEMBER", "COLLABORATOR"];

const NEW_PUSH = "a new push came after the review";
const NOT_BUILT = "the merge step can't read the checks and the grading yet";

const isTrusted = ({ author, authorAssociation }: Comment): boolean =>
  author === FACTORY_BOT || TRUSTED_ASSOCIATIONS.includes(authorAssociation);

type ExploreReport = { door: string; verdict: string };

function exploreReportIn({ body }: Comment): ExploreReport[] {
  const door = EXPLORE_DOOR.exec(body)?.[1];
  const verdict = EXPLORE_VERDICT.exec(body)?.[1];
  return door && verdict ? [{ door, verdict }] : [];
}

async function doorOf(ticket: IssueRef | null, body: string, github: typeof fetch): Promise<Door> {
  if (!ticket) return UNAPPROVED;
  const comments = await commentsOn(ticket, github);
  const report = comments.filter(isTrusted).flatMap(exploreReportIn).at(-1);
  if (!report) return UNAPPROVED;
  if (report.door === "two-way") return { type: "two-way" };
  return { type: "one-way", approved: report.verdict === "easy-call" && !NOT_APPROVED.test(body) };
}

async function blockOf(
  { pr, head, verdict, ticket }: MergeStepRequest,
  github: typeof fetch,
): Promise<string | null> {
  const pull = await readPull(pr, github);
  if (!pull?.open) return "the PR is no longer open";
  if (pull.headCommit !== head) return NEW_PUSH;
  const door = await doorOf(ticket, pull.body, github);
  const protectedPaths = protectedOf(await filesOf(pr, github));
  return blockBeforeCi({ verdict, door, protectedPaths });
}

const commentFor = (reason: string): string =>
  `## Factory merge\n\nNot merged: ${reason}. The PR stays as review left it, for a human.`;

export async function runMergeStep(
  request: MergeStepRequest,
  { github, print }: MergeStepDependencies,
): Promise<MergeStepEnd> {
  try {
    const reason = await blockOf(request, github);
    if (!reason) {
      print(NOT_BUILT);
      return { outcome: "failure", detail: NOT_BUILT, posted: false };
    }
    await commentOn(request.pr, commentFor(reason), github);
    print(reason);
    return { outcome: "left", detail: reason, posted: true };
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    const detail = `the merge step failed: ${error.failure.reason}`;
    print(detail);
    return { outcome: "failure", detail, posted: false };
  }
}
