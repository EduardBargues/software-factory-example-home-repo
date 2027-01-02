import { GithubError } from "../../adapters/github/client.ts";
import { createBranchWithOnly, readFileOn, replaceFileOn } from "../../adapters/github/files.ts";
import { readIssue } from "../../adapters/github/issues.ts";
import { closedPullsFrom, readPull } from "../../adapters/github/pulls.ts";
import type { Elapsed, RunSpan } from "./elapsed.ts";
import { RecordingError, failedJobsOf, runsOfTasks } from "./kept-runs.ts";
import type { KeptRun, Task } from "./kept-runs.ts";
import { numbersOf, recordOf } from "./numbers.ts";
import { RECORDS, parseRecords, previousFinish, withRecord } from "./records.ts";

export type FinishedPr = { repo: string; number: number; scores?: MeasuredScores };

export type MeasuredScores = Partial<Record<keyof TestScores, string>>;

export type TestScores = {
  coverage: number | null;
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
  run_spans: RunSpan[] | null;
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

const THROWAWAY = /^(throwaway|scratch)\b/i;
const TICKET_BRANCH = /issue-(\d+)$/;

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

  const { tasks: kept, expired } = await runsOfTasks(repo, ticket, pr.number, isOfThisPr, github);
  const { explore, implement, review, retro } = kept;

  const closed = await closedPullsFrom({ repo, branch: pull.branch }, github);
  const closedPrStops = closed
    .filter(({ number, merged }) => !merged && number !== pr.number)
    .map(({ closedAt }) => ({ started_at: closedAt, duration_ms: 0, isStop: true }))
    .filter(isOfThisPr);

  const from = new Date(Math.max(since, Date.parse(issue.createdAt)));
  const failuresOf = async (task: Task, target: number, kept: KeptRun[]): Promise<Set<string>> => {
    const jobs = await failedJobsOf(repo, task, target, from, github);
    const ours = target === ticket ? jobs.filter(isOfThisPr) : jobs;
    const keptFailures = kept.filter(({ outcome }) => outcome === "failure");
    return new Set([...ours, ...keptFailures].map(({ id }) => id));
  };
  const tasks = {
    explore: numbersOf(explore, await failuresOf("explore", ticket, explore)),
    implement: numbersOf(implement, await failuresOf("implement", ticket, implement)),
    review: numbersOf(review, await failuresOf("review", pr.number, review)),
    retro: numbersOf(retro, await failuresOf("retro", pr.number, retro)),
  };
  tasks.implement.stops += closedPrStops.length;
  const record = recordOf({
    ticket,
    pr,
    merged: pull.merged,
    finishedAt,
    from,
    tasks,
    kept,
    closedPrStops,
    expired,
  });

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
