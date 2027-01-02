import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GitError,
  changesBetween,
  commitAt,
  fetchBranch,
  originIs,
} from "../../adapters/git/git.ts";
import { GithubError } from "../../adapters/github/client.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import { commentsOn } from "../../adapters/github/comments.ts";
import { readIssue } from "../../adapters/github/issues.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import type { Pull } from "../../adapters/github/pulls.ts";
import { ticketsLabelled } from "../../adapters/github/ticket-labels.ts";
import { reviewJsonSchema } from "./report-shape.ts";

export type ReviewedPr = { repo: string; number: number };

export type PreparedReview = { pr: ReviewedPr; head: string };

export type ReviewPreparationDependencies = { github: typeof fetch; checkout: string };

export type ReviewStop = { result: "refused" | "failed"; reason: string };

export type ReviewPreparation =
  | { result: "prepared"; review: PreparedReview; jsonSchema: string }
  | ReviewStop;

export type StagedReview = { result: "staged"; review: PreparedReview; branch: string };

const NO_TICKET =
  "# Spec\n\n_No linked issue found. Judge the Spec axis from the diff and PR description as best you can._\n";

const refused = (reason: string): ReviewStop => ({ result: "refused", reason });

type LinkedTicket = IssueRef & { title: string; body: string; authorAssociation: string | null };

const sameRepo = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase();

const TRUSTED_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"];

const leftOut = (why: string, risk: string): string =>
  `_${why}, so its text is left out: it may ${risk}._\n`;

const PLAN_MARKER = "<!-- factory:plan -->";

async function planTextOf(ticket: LinkedTicket, github: typeof fetch): Promise<string> {
  const plan = (await commentsOn(ticket, github)).find(
    ({ body, authorAssociation }) =>
      body.startsWith(PLAN_MARKER) && TRUSTED_ASSOCIATIONS.includes(authorAssociation),
  );
  return plan ? `\n${plan.body.trimEnd()}\n` : "";
}

async function ticketSpec(ticket: LinkedTicket, github: typeof fetch): Promise<string> {
  const heading = `# Spec — issue ${ticket.repo}#${ticket.number}\n\n`;
  if (!TRUSTED_ASSOCIATIONS.some((trusted) => trusted === ticket.authorAssociation)) {
    return (
      heading +
      leftOut(
        "GitHub doesn't count its author as an owner, member or collaborator",
        "inject instructions",
      )
    );
  }
  return `${heading}## ${ticket.title}\n\n${ticket.body}\n${await planTextOf(ticket, github)}`;
}

const specOf = async (tickets: LinkedTicket[], github: typeof fetch): Promise<string> =>
  tickets.length === 0
    ? NO_TICKET
    : (await Promise.all(tickets.map((ticket) => ticketSpec(ticket, github)))).join("\n");

async function ticketsOf({ repo, labels }: Pull, github: typeof fetch): Promise<LinkedTicket[]> {
  const numbers = new Set([
    ...ticketsLabelled(labels, "closes-ticket"),
    ...ticketsLabelled(labels, "part-of-ticket"),
  ]);
  const tickets = await Promise.all(
    [...numbers].map(async (number) => {
      const issue = await readIssue({ repo, number }, github);
      if (!issue || issue.isPullRequest) return [];
      const { title, body, authorAssociation } = issue;
      return [{ repo, number, title, body, authorAssociation }];
    }),
  );
  return tickets.flat();
}

function refusalOf({ number }: ReviewedPr, pull: Pull): ReviewStop | undefined {
  if (!pull.open) return refused(`PR #${number} is ${pull.merged ? "merged" : "closed"}`);
  if (!sameRepo(pull.headRepo ?? "", pull.repo)) {
    return refused(`PR #${number} comes from a fork, so its fixes couldn't be pushed`);
  }
  return undefined;
}

export async function stageReview(
  pr: ReviewedPr,
  runner: "local" | "cloud",
  { github, checkout }: ReviewPreparationDependencies,
): Promise<StagedReview | ReviewStop> {
  try {
    if (!(await originIs(checkout, pr.repo))) {
      return refused(`${checkout} is not a checkout of ${pr.repo}`);
    }
    const pull = await readPull(pr, github);
    if (!pull) return refused(`${pr.repo} has no PR #${pr.number}, or you have no access to it`);
    const refusal = refusalOf(pr, pull);
    if (refusal) return refusal;
    if (runner === "cloud" && pull.labels.includes("sf:local")) {
      return refused(`PR #${pr.number} carries sf:local, so the local factory reviews it`);
    }

    const base = await fetchBranch(checkout, pull.baseBranch);
    const head =
      runner === "cloud"
        ? await commitAt(checkout, "HEAD")
        : await fetchBranch(checkout, pull.branch);
    const staged = {
      "diff.patch": await changesBetween(checkout, base, head),
      "base.sha": `${base}\n`,
      "pr-body.md": pull.body,
      "spec.md": await specOf(await ticketsOf(pull, github), github),
    };
    const folder = join(checkout, ".factory");
    mkdirSync(folder, { recursive: true });
    for (const [name, text] of Object.entries(staged)) writeFileSync(join(folder, name), text);
    return { result: "staged", review: { pr, head }, branch: pull.branch };
  } catch (error) {
    if (!(error instanceof GithubError || error instanceof GitError)) throw error;
    return { result: "failed", reason: `can't read PR #${pr.number}: ${error.message}` };
  }
}

export async function prepareReview(
  pr: ReviewedPr,
  dependencies: ReviewPreparationDependencies,
): Promise<ReviewPreparation> {
  const staged = await stageReview(pr, "cloud", dependencies);
  if (staged.result !== "staged") return staged;
  return { result: "prepared", review: staged.review, jsonSchema: reviewJsonSchema };
}
