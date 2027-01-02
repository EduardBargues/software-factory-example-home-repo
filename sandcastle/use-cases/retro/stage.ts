import { rmSync } from "node:fs";
import {
  readIssueHistory,
  readPullHistory,
  reviewCommentsOn,
  timelineOf,
} from "../../adapters/github/histories.ts";
import type { TimelineEvent } from "../../adapters/github/histories.ts";
import { readPullDiff } from "../../adapters/github/pulls.ts";
import { renderPr } from "./cycle-files.ts";
import type { Comment } from "./cycle-files.ts";
import { renderExplore, renderTicket } from "./ticket-file.ts";
import type { MissingRun } from "./runs.ts";
import { cycleOf, findRuns, writeStagedFiles } from "./staged-runs.ts";
import type { ExploreReport } from "./step-files.ts";
import { StagingStopped, reading, refuse, refuseSecondPost, ticketOf } from "./stopping.ts";

export type RetroStagingRequest =
  | { kind: "pr"; repo: string; pr: number; willPost: boolean }
  | {
      kind: "explore";
      repo: string;
      ticket: number;
      report: ExploreReport;
      runUrl: string;
      willPost: boolean;
    };

export type RetroOrigin =
  | {
      kind: "pr";
      pr: { number: number; title: string; url: string; outcome: "merged" | "closed" };
      prDiff: "staged" | "too-large";
    }
  | { kind: "explore"; verdict: "needs-a-human" | "blocked"; reason: string; runUrl: string };

export type RetroStagingDependencies = {
  github: typeof fetch;
  stagedFilesFolder: string;
  localRunsFolder: string;
};

export type StagedRetroCycle = {
  repo: string;
  ticket: { number: number; title: string };
  origin: RetroOrigin;
  keptCloudRuns: { artifactName: string; workflowRunUrl: string; artifactUrl: string }[];
  localRunSummaryFiles: string[];
  missingRuns: MissingRun[];
};

export type RetroStaging =
  | { kind: "staged"; cycle: StagedRetroCycle }
  | { kind: "refused"; reason: string }
  | { kind: "unreadable"; reason: string };

const NO_DIFF = "No diff: GitHub refuses to send it because it is too large.\n";

const isComment = ({ event }: TimelineEvent): boolean => event === "commented";

const commentIn = ({ actor, body, at }: TimelineEvent): Comment => ({
  author: actor ?? "?",
  body: body ?? "",
  at: at ?? "",
});

async function stageExplore(
  {
    repo,
    ticket: ticketNumber,
    report,
    runUrl,
    willPost,
  }: Extract<RetroStagingRequest, { kind: "explore" }>,
  dependencies: RetroStagingDependencies,
): Promise<StagedRetroCycle> {
  const { github } = dependencies;
  const name = `ticket #${ticketNumber}`;
  const { value: verdict, reason } = report.verdict;
  if (verdict === "easy-call" || verdict === "already-built")
    return refuse(`${name}'s explore verdict is ${verdict}: it starts no retro`);
  if (willPost)
    await refuseSecondPost(name, { repo, key: { kind: "explore", url: runUrl } }, github);
  const ref = { repo, number: ticketNumber };
  const ticket =
    (await reading(name, readIssueHistory(ref, github))) ?? refuse(`${repo} has no ${name}`);
  const runs = await findRuns({ repo, ticket: ticketNumber, pr: null }, null, dependencies);
  const timeline = await reading(`the timeline of ${name}`, timelineOf(ref, github));
  const files = {
    "explore.md": renderExplore(report, runUrl),
    "ticket.md": renderTicket({ ...ticket, parentBody: ticket.parent?.body ?? null, timeline }),
  };
  await writeStagedFiles(repo, { files, runs }, dependencies);
  return cycleOf(repo, ticket, { kind: "explore", verdict, reason, runUrl }, runs);
}

async function stagePr(
  { repo: askedRepo, pr: number, willPost }: Extract<RetroStagingRequest, { kind: "pr" }>,
  dependencies: RetroStagingDependencies,
): Promise<StagedRetroCycle> {
  const { github } = dependencies;
  const prName = `PR #${number}`;
  const pull =
    (await reading(prName, readPullHistory({ repo: askedRepo, number }, github))) ??
    refuse(`${askedRepo} has no ${prName}`);
  const { repo } = pull;
  const { closedAt } = pull;
  if (!closedAt) return refuse(`${prName} is still open`);
  if (willPost) {
    await refuseSecondPost(prName, { repo, key: { kind: "pr", url: pull.url } }, github);
  }
  const ref = ticketOf(prName, pull);
  const ticket =
    (await reading(`ticket #${ref.number}`, readIssueHistory(ref, github))) ??
    refuse(`${repo} has no ticket #${ref.number}, which ${prName} names`);

  const { title, url, branch, mergedAt } = pull;
  const runs = await findRuns(
    { repo, ticket: ref.number, pr: number },
    { branch, closedAt },
    dependencies,
  );

  const ticketTimeline = await reading(
    `the timeline of ticket #${ref.number}`,
    timelineOf(ref, github),
  );
  const timeline = await reading(`the timeline of ${prName}`, timelineOf({ repo, number }, github));
  const reviewComments = await reading(
    `the review comments of ${prName}`,
    reviewCommentsOn({ repo, number }, github),
  );
  const comments = [
    ...timeline.filter(isComment).map(commentIn),
    ...reviewComments.map(({ author, path, body, at }) => ({
      author: author ?? "?",
      body: `On ${path}: ${body}`,
      at,
    })),
  ].toSorted((a, b) => a.at.localeCompare(b.at));

  const diff = await reading(`the diff of ${prName}`, readPullDiff({ repo, number }, github));

  const files = {
    "diff.patch": diff.kind === "read" ? diff.text : NO_DIFF,
    "pr.md": renderPr({
      ...pull,
      closedAt,
      number,
      headRefName: branch,
      comments,
      timeline: timeline.filter((event) => !isComment(event)),
    }),
    "ticket.md": renderTicket({
      ...ticket,
      parentBody: ticket.parent?.body ?? null,
      timeline: ticketTimeline,
    }),
  };
  await writeStagedFiles(repo, { files, runs }, dependencies);

  const pr = { number, title, url, outcome: mergedAt ? "merged" : "closed" } as const;
  const prDiff = diff.kind === "read" ? "staged" : "too-large";
  return cycleOf(repo, ticket, { kind: "pr", pr, prDiff }, runs);
}

async function stage(
  request: RetroStagingRequest,
  dependencies: RetroStagingDependencies,
): Promise<StagedRetroCycle> {
  rmSync(dependencies.stagedFilesFolder, { recursive: true, force: true });
  return request.kind === "pr"
    ? stagePr(request, dependencies)
    : stageExplore(request, dependencies);
}

export async function stageRetro(
  request: RetroStagingRequest,
  dependencies: RetroStagingDependencies,
): Promise<RetroStaging> {
  try {
    return { kind: "staged", cycle: await stage(request, dependencies) };
  } catch (error) {
    if (error instanceof StagingStopped) return { kind: error.kind, reason: error.message };
    throw error;
  }
}
