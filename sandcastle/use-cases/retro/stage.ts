import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { artifactsOf, downloadArtifact, workflowRunsOn } from "../../adapters/github/actions.ts";
import type { Artifact, WorkflowRun } from "../../adapters/github/actions.ts";
import { GithubError } from "../../adapters/github/client.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import {
  readIssueHistory,
  readPullHistory,
  reviewCommentsOn,
  timelineOf,
} from "../../adapters/github/histories.ts";
import type { PullHistory, TimelineEvent } from "../../adapters/github/histories.ts";
import { openIssuesLabelled } from "../../adapters/github/issues.ts";
import { readPullDiff } from "../../adapters/github/pulls.ts";
import { renderExplore, renderPr, renderRunsIndex, renderTicket } from "./cycle-files.ts";
import type { Comment } from "./cycle-files.ts";
import { describeMissing } from "./proposals.ts";
import { transcriptOf } from "./run-summary.ts";
import { runsOfCycle } from "./runs.ts";
import type { CycleRuns, MissingRun } from "./runs.ts";
import type { ExploreReport } from "./step-files.ts";
import { RETRO_LABEL, isRetroTicketOf } from "./tickets.ts";
import type { SecondPostKey } from "./tickets.ts";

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

const REVIEW_WORKFLOW = "agent-review.yml";

const NO_DIFF = "No diff: GitHub refuses to send it because it is too large.\n";

export const TICKET_IN_BRANCH = /(?<![A-Za-z0-9])issue-(\d+)(?![A-Za-z0-9])/;

class StagingStopped extends Error {
  readonly kind: "refused" | "unreadable";

  constructor(kind: "refused" | "unreadable", reason: string) {
    super(reason);
    this.kind = kind;
  }
}

const refuse = (reason: string): never => {
  throw new StagingStopped("refused", reason);
};

async function reading<T>(what: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    throw new StagingStopped("unreadable", `can't read ${what}: ${error.failure.reason}`);
  }
}

const refTo = ({ repo, number }: IssueRef): string => `${repo}#${number}`;

const namesOf = (tickets: IssueRef[]): string => tickets.map(refTo).join(", ");

function ticketOf(prName: string, { repo, branch, closes }: PullHistory): IssueRef {
  const named = TICKET_IN_BRANCH.exec(branch)?.[1];
  if (named) {
    const ticket = { repo, number: Number(named) };
    if (closes.length === 0 || closes.some((closed) => refTo(closed) === refTo(ticket))) {
      return ticket;
    }
    return refuse(
      `${prName}'s branch names ${refTo(ticket)}, but it closes only ${namesOf(closes)}`,
    );
  }
  const [ticket, ...others] = closes;
  if (!ticket) {
    return refuse(
      `${prName} names no ticket: its branch has no issue-<number> and it closes no ticket`,
    );
  }
  if (others.length > 0) {
    return refuse(`${prName} closes several tickets and its branch names none: ${namesOf(closes)}`);
  }
  return ticket;
}

const isComment = ({ event }: TimelineEvent): boolean => event === "commented";

const commentIn = ({ actor, body, at }: TimelineEvent): Comment => ({
  author: actor ?? "?",
  body: body ?? "",
  at: at ?? "",
});

async function refuseSecondPost(
  name: string,
  { repo, key }: { repo: string; key: SecondPostKey },
  github: typeof fetch,
): Promise<void> {
  const open = await openIssuesLabelled(repo, RETRO_LABEL, github);
  if (open.kind === "not-read") {
    throw new StagingStopped("unreadable", `can't read the open retro issues: ${open.reason}`);
  }
  const earlier = open.issues.find((issue) => isRetroTicketOf(key, issue));
  if (earlier) {
    refuse(`${name} already has an open retro ticket, ${earlier.url}: close it to post another`);
  }
}

type ReviewedBranch = { branch: string; closedAt: string };

async function reviewRunsOf(
  repo: string,
  { branch, closedAt }: ReviewedBranch,
  github: typeof fetch,
): Promise<WorkflowRun[]> {
  const runs =
    (await reading("the review runs", workflowRunsOn({ repo, branch }, REVIEW_WORKFLOW, github))) ??
    [];
  return runs.filter(({ createdAt }) => Date.parse(createdAt) <= Date.parse(closedAt));
}

async function findRuns(
  { repo, ticket, pr }: { repo: string; ticket: number; pr: number | null },
  reviewed: ReviewedBranch | null,
  { github, localRunsFolder }: RetroStagingDependencies,
): Promise<CycleRuns> {
  const reviewRuns = reviewed ? await reviewRunsOf(repo, reviewed, github) : [];
  const artifacts = await reading("the kept runs", artifactsOf(repo, github));
  const localRunsFolderFileNames = existsSync(localRunsFolder) ? readdirSync(localRunsFolder) : [];
  const runs = runsOfCycle({ ticket, pr }, { artifacts, reviewRuns, localRunsFolderFileNames });
  if (runs.keptArtifacts.length + runs.localRunSummaryFiles.length > 0) return runs;
  const missing = runs.missingRuns.map(describeMissing).join(", ");
  const cycle = pr === null ? `ticket #${ticket}'s explore` : `PR #${pr}'s cycle`;
  return refuse(`${cycle} has no kept run, in the cloud or locally: ${missing}`);
}

async function writeRuns(
  repo: string,
  { keptArtifacts, localRunSummaryFiles, missingRuns }: CycleRuns,
  { localRunsFolder, unfinishedFolder }: { localRunsFolder: string; unfinishedFolder: string },
): Promise<void> {
  const localFolder = join(unfinishedFolder, "runs", "local");
  mkdirSync(localFolder, { recursive: true });
  for (const artifact of keptArtifacts) {
    const folder = join(unfinishedFolder, "runs", artifact.name);
    await reading(artifact.name, downloadArtifact(repo, artifact, folder));
  }
  const local = localRunSummaryFiles.map((summary) => {
    const transcript = transcriptOf(summary);
    return {
      summary,
      transcript: existsSync(join(localRunsFolder, transcript)) ? transcript : null,
    };
  });
  const localFiles = local.flatMap(({ summary, transcript }) =>
    transcript ? [summary, transcript] : [summary],
  );
  for (const file of localFiles) cpSync(join(localRunsFolder, file), join(localFolder, file));
  const missing = missingRuns.map(describeMissing);
  writeFileSync(
    join(unfinishedFolder, "runs.md"),
    renderRunsIndex({ kept: keptArtifacts, local, missing }),
  );
}

const keptCloudRun = (repo: string, { id, name, runId }: Artifact) => {
  const workflowRunUrl = `https://github.com/${repo}/actions/runs/${runId}`;
  return { artifactName: name, workflowRunUrl, artifactUrl: `${workflowRunUrl}/artifacts/${id}` };
};

async function writeStagedFiles(
  repo: string,
  { files, runs }: { files: Record<string, string>; runs: CycleRuns },
  { stagedFilesFolder, localRunsFolder }: RetroStagingDependencies,
): Promise<void> {
  const unfinishedFolder = mkdtempSync(join(tmpdir(), "retro-cycle-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(unfinishedFolder, name), text);
    }
    await writeRuns(repo, runs, { localRunsFolder, unfinishedFolder });
    cpSync(unfinishedFolder, stagedFilesFolder, { recursive: true });
  } finally {
    rmSync(unfinishedFolder, { recursive: true });
  }
}

const cycleOf = (
  repo: string,
  ticket: { number: number; title: string },
  origin: RetroOrigin,
  runs: CycleRuns,
): StagedRetroCycle => ({
  repo,
  ticket: { number: ticket.number, title: ticket.title },
  origin,
  keptCloudRuns: runs.keptArtifacts.map((artifact) => keptCloudRun(repo, artifact)),
  localRunSummaryFiles: runs.localRunSummaryFiles,
  missingRuns: runs.missingRuns,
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
