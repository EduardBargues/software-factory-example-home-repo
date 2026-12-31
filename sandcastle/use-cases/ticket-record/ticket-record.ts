import { z } from "zod";
import {
  artifactsOf,
  jobsOf,
  readFromArtifact,
  workflowRunsSince,
} from "../../adapters/github/actions.ts";
import { GithubError } from "../../adapters/github/client.ts";
import { createBranchWithOnly, readFileOn, replaceFileOn } from "../../adapters/github/files.ts";
import { readIssue } from "../../adapters/github/issues.ts";
import { closedPullsFrom, readPull } from "../../adapters/github/pulls.ts";
import type { Artifact, Job } from "../../adapters/github/actions.ts";
import { elapsedOf } from "./elapsed.ts";
import type { Elapsed } from "./elapsed.ts";

export type FinishedPr = { repo: string; number: number; scores?: MeasuredScores };

export type MeasuredScores = Partial<Record<keyof TestScores, string>>;

export type TestScores = {
  coverage: number | null;
  mutation_score: number | null;
  changed_mutation_score: number | null;
};

export type TaskNumbers = {
  stops: number;
  runs: number;
  models: string[];
  failed_runs: number;
  agent_minutes: number;
  cost_usd: number;
  tokens: { input: number; output: number; cache_read: number; cache_creation: number };
};

export type TicketRecord = TestScores & {
  ticket: number;
  pr: number;
  outcome: "merged" | "closed";
  finished_at: string;
  stops: number;
  failed_runs: number;
  agent_minutes: number;
  cost_usd: number;
  cost_complete: boolean;
  elapsed_minutes: Elapsed | null;
  tasks: Record<"explore" | "implement" | "review" | "retro", TaskNumbers>;
};

export type TicketRecordDependencies = { github: typeof fetch };

export type TicketRecordRefusal = "pr-not-found" | "pr-open" | "no-ticket";

export type TicketRecordFailure =
  | { reason: "github-failed"; error: string }
  | { reason: "unreadable-records"; error: string }
  | { reason: "unreadable-run"; run: string; error: string };

export type TicketRecording =
  | { result: "recorded"; record: TicketRecord }
  | { result: "skipped"; reason: "throwaway-ticket" }
  | { result: "refused"; reason: TicketRecordRefusal }
  | { result: "failed"; failure: TicketRecordFailure };

export type RecordTicket = (
  pr: FinishedPr,
  dependencies: TicketRecordDependencies,
) => Promise<TicketRecording>;

const RECORDS = { branch: "metrics", path: "ticket-records.jsonl" };

const THROWAWAY = /^(throwaway|scratch)\b/i;
const STOPPING_VERDICTS = ["needs-a-human", "changes-required"];
const TICKET_BRANCH = /issue-(\d+)$/;
const RUN_ARTIFACT = /^run-([a-z]+)-(\d+)-(\d+-\d+)$/;
const PERCENTAGE = /^\d+(\.\d+)?$/;
const FAILED = ["failure", "timed_out"];

const keptRun = z.object({
  model: z.string(),
  started_at: z.iso.datetime(),
  duration_ms: z.number(),
  outcome: z.string(),
  detail: z.string(),
  cost_usd: z.number().optional(),
  tokens: z
    .object({
      input: z.number(),
      output: z.number(),
      cache_read: z.number(),
      cache_creation: z.number(),
    })
    .optional(),
});

type KeptRun = z.infer<typeof keptRun> & { id: string };

type Task = keyof TicketRecord["tasks"];

const storedRecord = z.looseObject({
  ticket: z.number(),
  pr: z.number(),
  finished_at: z.iso.datetime(),
});

type StoredRecord = z.infer<typeof storedRecord>;

class RecordingError extends Error {
  readonly failure: TicketRecordFailure;

  constructor(failure: TicketRecordFailure) {
    super(failure.error);
    this.failure = failure;
  }
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const minutesOf = (runs: KeptRun[]): number =>
  Math.round(sum(runs.map(({ duration_ms }) => duration_ms)) / 6000) / 10;

const dollarsOf = (runs: KeptRun[]): number =>
  Math.round(sum(runs.map(({ cost_usd }) => cost_usd ?? 0)) * 100) / 100;

const tokensOf = (runs: KeptRun[], kind: keyof TaskNumbers["tokens"]): number =>
  sum(runs.map(({ tokens }) => tokens?.[kind] ?? 0));

const isStop = ({ detail }: KeptRun): boolean => STOPPING_VERDICTS.includes(detail);

const numbersOf = (runs: KeptRun[], failedRuns: number): TaskNumbers => ({
  stops: runs.filter(isStop).length,
  runs: runs.length,
  models: [...new Set(runs.map(({ model }) => model))].toSorted(),
  failed_runs: failedRuns,
  agent_minutes: minutesOf(runs),
  cost_usd: dollarsOf(runs),
  tokens: {
    input: tokensOf(runs, "input"),
    output: tokensOf(runs, "output"),
    cache_read: tokensOf(runs, "cache_read"),
    cache_creation: tokensOf(runs, "cache_creation"),
  },
});

const agentStarted = ({ steps }: Job, task: Task): boolean =>
  steps.some(({ name, conclusion }) => name.toLowerCase() === task && conclusion !== "skipped");

const hasFailed = (job: Job, task: Task): boolean =>
  FAILED.includes(job.conclusion ?? "") ||
  (job.conclusion === "cancelled" && agentStarted(job, task));

const percentageOf = (score = ""): number | null =>
  PERCENTAGE.test(score) && Number(score) <= 100 ? Number(score) : null;

const scoresOf = (scores: MeasuredScores): TestScores => ({
  coverage: percentageOf(scores.coverage),
  mutation_score: percentageOf(scores.mutation_score),
  changed_mutation_score: percentageOf(scores.changed_mutation_score),
});

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function readRun(repo: string, artifact: Artifact): Promise<KeptRun> {
  try {
    const summary: unknown = JSON.parse(await readFromArtifact(repo, artifact, "run-summary.json"));
    return { ...keptRun.parse(summary), id: RUN_ARTIFACT.exec(artifact.name)?.[3] ?? "" };
  } catch (error) {
    const run = artifact.name;
    throw new RecordingError({ reason: "unreadable-run", run, error: messageOf(error) });
  }
}

async function readRuns(repo: string, artifacts: Artifact[]): Promise<KeptRun[]> {
  const runs: KeptRun[] = [];
  for (const artifact of artifacts) runs.push(await readRun(repo, artifact));
  return runs;
}

async function failedJobsOf(
  repo: string,
  task: Task,
  target: number,
  since: Date,
  github: typeof fetch,
): Promise<{ id: string; started_at: string }[]> {
  const jobName = new RegExp(`(^| / )${task} #${target}$`);
  const runs = await workflowRunsSince(repo, `agent-${task}.yml`, since, github);
  const failed: { id: string; started_at: string }[] = [];
  for (const { id, attempts, conclusion } of runs) {
    if (attempts === 1 && ["success", "skipped"].includes(conclusion ?? "")) continue;
    const jobs = await jobsOf(repo, id, github);
    failed.push(
      ...jobs
        .filter((job) => jobName.test(job.name) && hasFailed(job, task))
        .map(({ attempt, startedAt }) => ({ id: `${id}-${attempt}`, started_at: startedAt })),
    );
  }
  return failed;
}

function parseRecords(text: string): StoredRecord[] {
  const lines = text.split("\n").filter(Boolean);
  try {
    return lines.map((line) => storedRecord.parse(JSON.parse(line)));
  } catch (error) {
    throw new RecordingError({ reason: "unreadable-records", error: messageOf(error) });
  }
}

function previousFinish(records: StoredRecord[], ticket: number, finishedAt: string): number {
  const finishes = records
    .filter((record) => record.ticket === ticket)
    .map((record) => Date.parse(record.finished_at))
    .filter((finish) => finish < Date.parse(finishedAt));
  return Math.max(Number.NEGATIVE_INFINITY, ...finishes);
}

function withRecord(records: StoredRecord[], record: TicketRecord): string {
  const isNew = records.every(({ pr }) => pr !== record.pr);
  const updated = records.map((old) => (old.pr === record.pr ? record : old));
  return [...updated, ...(isNew ? [record] : [])]
    .map((each) => `${JSON.stringify(each)}\n`)
    .join("");
}

const run: RecordTicket = async (pr, { github }) => {
  const { repo } = pr;
  const pull = await readPull(pr, github);
  if (!pull) return { result: "refused", reason: "pr-not-found" };
  if (!pull.closedAt) return { result: "refused", reason: "pr-open" };
  const finishedAt = pull.closedAt;
  const ticket = Number(TICKET_BRANCH.exec(pull.branch)?.[1]);
  const issue = ticket ? await readIssue({ repo, number: ticket }, github) : undefined;
  if (!issue) return { result: "refused", reason: "no-ticket" };
  if (THROWAWAY.test(issue.title)) return { result: "skipped", reason: "throwaway-ticket" };

  const file = { repo, ...RECORDS };
  const stored = await readFileOn(file, github);
  const records = parseRecords(stored?.text ?? "");

  const since = previousFinish(records, ticket, finishedAt);
  const isOfThisPr = ({ started_at }: { started_at: string }): boolean =>
    Date.parse(started_at) > since && Date.parse(started_at) <= Date.parse(finishedAt);

  const artifacts = await artifactsOf(repo, github);
  const expired: Artifact[] = [];
  const runsOf = async (task: Task, target: number): Promise<KeptRun[]> => {
    const ours = artifacts.filter(({ name }) => {
      const [, ofTask, ofTarget] = RUN_ARTIFACT.exec(name) ?? [];
      return ofTask === task && Number(ofTarget) === target;
    });
    expired.push(...ours.filter((artifact) => artifact.expired));
    return readRuns(
      repo,
      ours.filter((artifact) => !artifact.expired),
    );
  };
  const explore = (await runsOf("explore", ticket)).filter(isOfThisPr);
  const implement = (await runsOf("implement", ticket)).filter(isOfThisPr);
  const review = await runsOf("review", pr.number);
  const retro = await runsOf("retro", pr.number);
  const runs = [...explore, ...implement, ...review, ...retro];

  const closed = await closedPullsFrom({ repo, branch: pull.branch }, github);
  const closedPrStops = closed
    .filter(({ number, merged }) => !merged && number !== pr.number)
    .map(({ closedAt }) => ({ started_at: closedAt, duration_ms: 0, isStop: true }))
    .filter(isOfThisPr);

  const from = new Date(Math.max(since, Date.parse(issue.createdAt)));
  const failuresOf = async (task: Task, target: number, kept: KeptRun[]): Promise<number> => {
    const jobs = await failedJobsOf(repo, task, target, from, github);
    const ours = target === ticket ? jobs.filter(isOfThisPr) : jobs;
    const keptFailures = kept.filter(({ outcome }) => outcome === "failure");
    return new Set([...ours, ...keptFailures].map(({ id }) => id)).size;
  };
  const tasks = {
    explore: numbersOf(explore, await failuresOf("explore", ticket, explore)),
    implement: numbersOf(implement, await failuresOf("implement", ticket, implement)),
    review: numbersOf(review, await failuresOf("review", pr.number, review)),
    retro: numbersOf(retro, await failuresOf("retro", pr.number, retro)),
  };
  tasks.implement.stops += closedPrStops.length;
  const allCosted = runs.every(({ cost_usd }) => cost_usd !== undefined);

  const keptBeforeTheEnd = [...explore, ...implement, ...review].map((each) => ({
    ...each,
    isStop: isStop(each),
  }));
  const beforeTheEnd = keptBeforeTheEnd.length === 0 ? [] : [...keptBeforeTheEnd, ...closedPrStops];

  const record: TicketRecord = {
    ticket,
    pr: pr.number,
    outcome: pull.merged ? "merged" : "closed",
    finished_at: finishedAt,
    stops: sum(Object.values(tasks).map(({ stops }) => stops)),
    failed_runs: sum(Object.values(tasks).map(({ failed_runs }) => failed_runs)),
    agent_minutes: minutesOf(runs),
    cost_usd: dollarsOf(runs),
    ...scoresOf((pull.merged && pr.scores) || {}),
    cost_complete: runs.length > 0 && expired.length === 0 && allCosted,
    elapsed_minutes:
      expired.length === 0 ? elapsedOf(beforeTheEnd, from.getTime(), Date.parse(finishedAt)) : null,
    tasks,
  };

  const text = withRecord(records, record);
  const message = `Record ticket #${ticket} (PR #${pr.number})`;
  if (stored) await replaceFileOn(file, { text, sha: stored.sha }, message, github);
  else await createBranchWithOnly(file, text, message, github);
  return { result: "recorded", record };
};

export const recordTicket: RecordTicket = async (pr, dependencies) => {
  try {
    return await run(pr, dependencies);
  } catch (error) {
    if (error instanceof GithubError) {
      return { result: "failed", failure: { reason: "github-failed", error: error.message } };
    }
    if (error instanceof RecordingError) return { result: "failed", failure: error.failure };
    throw error;
  }
};
