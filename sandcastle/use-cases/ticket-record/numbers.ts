import type { Artifact } from "../../adapters/github/actions.ts";
import { elapsedOf, spansOf } from "./elapsed.ts";
import type { TimedRun } from "./elapsed.ts";
import type { KeptRun, Task } from "./kept-runs.ts";
import type {
  FinishedPr,
  MeasuredScores,
  TaskNumbers,
  TestScores,
  TicketRecord,
} from "./ticket-record.ts";

const STOPPING_VERDICTS = ["needs-a-human", "changes-required"];
const PERCENTAGE = /^\d+(\.\d+)?$/;

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const minutesOf = (runs: KeptRun[]): number =>
  Math.round(sum(runs.map(({ duration_ms }) => duration_ms)) / 6000) / 10;

const dollarsOf = (runs: KeptRun[]): number =>
  Math.round(sum(runs.map(({ cost_usd }) => cost_usd ?? 0)) * 100) / 100;

const tokensOf = (runs: KeptRun[], kind: keyof TaskNumbers["tokens"]): number =>
  sum(runs.map(({ tokens }) => tokens?.[kind] ?? 0));

export const isStop = ({ detail }: KeptRun): boolean => STOPPING_VERDICTS.includes(detail);

export const numbersOf = (runs: KeptRun[], failedRunIds: Set<string>): TaskNumbers => ({
  stops: runs.filter(isStop).length,
  runs: new Set([...runs.map(({ id }) => id), ...failedRunIds]).size,
  models: [...new Set(runs.map(({ model }) => model))].toSorted(),
  failed_runs: failedRunIds.size,
  agent_minutes: minutesOf(runs),
  cost_usd: dollarsOf(runs),
  tokens: {
    input: tokensOf(runs, "input"),
    output: tokensOf(runs, "output"),
    cache_read: tokensOf(runs, "cache_read"),
    cache_creation: tokensOf(runs, "cache_creation"),
  },
});

const percentageOf = (score = ""): number | null =>
  PERCENTAGE.test(score) && Number(score) <= 100 ? Number(score) : null;

const scoresOf = (scores: MeasuredScores): TestScores => ({
  coverage: percentageOf(scores.coverage),
});

export function recordOf({
  ticket,
  pr,
  merged,
  finishedAt,
  from,
  tasks,
  kept: { explore, implement, review, retro },
  closedPrStops,
  expired,
}: {
  ticket: number;
  pr: FinishedPr;
  merged: boolean;
  finishedAt: string;
  from: Date;
  tasks: TicketRecord["tasks"];
  kept: Record<Task, KeptRun[]>;
  closedPrStops: TimedRun[];
  expired: Artifact[];
}): TicketRecord {
  const runs = [...explore, ...implement, ...review, ...retro];
  const allCosted = runs.every(({ cost_usd }) => cost_usd !== undefined);

  const keptBeforeTheEnd = [...explore, ...implement, ...review].map((each) => ({
    ...each,
    isStop: isStop(each),
  }));
  const beforeTheEnd = keptBeforeTheEnd.length === 0 ? [] : [...keptBeforeTheEnd, ...closedPrStops];

  const isKept = expired.length === 0;
  const record: TicketRecord = {
    ticket,
    pr: pr.number,
    outcome: merged ? "merged" : "closed",
    finished_at: finishedAt,
    stops: sum(Object.values(tasks).map(({ stops }) => stops)),
    failed_runs: sum(Object.values(tasks).map(({ failed_runs }) => failed_runs)),
    agent_minutes: minutesOf(runs),
    cost_usd: dollarsOf(runs),
    ...scoresOf((merged && pr.scores) || {}),
    cost_complete: runs.length > 0 && isKept && allCosted,
    elapsed_minutes: isKept
      ? elapsedOf(beforeTheEnd, from.getTime(), Date.parse(finishedAt))
      : null,
    run_spans: isKept ? spansOf(runs) : null,
    tasks,
  };
  return record;
}
