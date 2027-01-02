import { NUMBER_NAMES, TASK_NAMES, TASK_NUMBER_NAMES, TIME_PARTS } from "./load.ts";
import type {
  ChildRepo,
  LoadedRecords,
  NumberName,
  RunSpan,
  TaskName,
  TaskNumberName,
  Ticket,
  TimeSpent,
} from "./load.ts";

export type Range = { repo: ChildRepo | "all"; last: number | "all" };

export type Figure = { figure: number | null; isAtLeast: boolean };

export type Compared = Figure & { before: Figure | null };

export type NumberView = Compared & { name: NumberName };

export type TaskNumberView = {
  name: TaskNumberName;
  byTask: (Figure & { task: TaskName })[];
};

export type Totals = {
  merged: number;
  closed: number;
  stopsKnown: number;
  withoutHuman: number;
  cost: Figure;
};

export type Week = Totals & { monday: string; runsInFlight: number | null };

export type RangeView = {
  totals: Totals;
  weeks: Week[];
  highestInFlight: Compared;
  numbers: NumberView[];
  ticketsBefore: number;
  taskNumbers: TaskNumberView[];
  successRates: (Compared & { task: TaskName })[];
  taskModels: { task: TaskName; models: string[] }[];
  timeToMerge: { tickets: number; averageMinutes: TimeSpent } | null;
  tickets: Ticket[];
};

export type ShowRange = (records: LoadedRecords, range: Range) => RangeView;

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const FIRST_MONDAY = 4 * DAY;

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const isMerged = ({ outcome }: Ticket): boolean => outcome === "merged";

function figureOf(
  name: NumberName | TaskNumberName,
  tickets: Ticket[],
  valueOf: (ticket: Ticket) => number | null,
): Figure {
  const values = tickets.map(valueOf).filter((value) => value !== null);
  const isCost = name === "cost_usd";
  const over = isCost ? tickets.filter(isMerged).length : values.length;
  const figure = over > 0 && values.length > 0 ? sum(values) / over : null;
  const isAtLeast = isCost && figure !== null && tickets.some(({ costComplete }) => !costComplete);
  return { figure, isAtLeast };
}

function taskNumbersOf(tickets: Ticket[]): TaskNumberView[] {
  const shown = TASK_NUMBER_NAMES.filter((name) =>
    tickets.some(({ tasks }) => TASK_NAMES.some((task) => tasks[task].numbers[name] !== null)),
  );
  return shown.map((name) => ({
    name,
    byTask: TASK_NAMES.map((task) => ({
      task,
      ...figureOf(name, tickets, ({ tasks }) => tasks[task].numbers[name]),
    })),
  }));
}

function successRateOf(tickets: Ticket[], task: TaskName): Figure {
  const known = tickets.flatMap(({ tasks }) => {
    const { runs, failed_runs } = tasks[task].numbers;
    if (runs === null || failed_runs === null) return [];
    const total = Math.max(runs, failed_runs);
    return [{ total, usable: total - failed_runs }];
  });
  const runs = sum(known.map((each) => each.total));
  if (runs === 0) return { figure: null, isAtLeast: false };
  const usable = sum(known.map((each) => each.usable));
  const figure = usable < runs ? Math.min((usable / runs) * 100, 99.9) : 100;
  return { figure, isAtLeast: false };
}

function totalsOf(tickets: Ticket[]): Totals {
  const merged = tickets.filter(isMerged);
  const costs = tickets.map(({ numbers }) => numbers.cost_usd).filter((cost) => cost !== null);
  const isUnknown = tickets.length > 0 && costs.length === 0;
  return {
    merged: merged.length,
    closed: tickets.length - merged.length,
    stopsKnown: tickets.filter(({ numbers }) => numbers.stops !== null).length,
    withoutHuman: merged.filter(({ numbers }) => numbers.stops === 0).length,
    cost: {
      figure: isUnknown ? null : sum(costs),
      isAtLeast: !isUnknown && tickets.some(({ costComplete }) => !costComplete),
    },
  };
}

const weekOf = ({ finishedAt }: Ticket): number =>
  Math.floor((Date.parse(finishedAt) - FIRST_MONDAY) / WEEK);

function peakIn(spans: RunSpan[], from: number, isMeasured: boolean): number | null {
  const to = from + WEEK;
  const moments = [from, ...spans.map(({ startedAt }) => startedAt)].filter(
    (moment) => moment >= from && moment < to,
  );
  const inFlightAt = (moment: number): number =>
    spans.filter(({ startedAt, finishedAt }) => startedAt <= moment && moment < finishedAt).length;
  const peak = Math.max(...moments.map(inFlightAt));
  return peak > 0 || isMeasured ? peak : null;
}

function weeksOf(tickets: Ticket[]): Week[] {
  const byWeek = Map.groupBy(tickets, weekOf);
  const [first = 0, last = -1] = [tickets.at(0), tickets.at(-1)].map((ticket) =>
    ticket ? weekOf(ticket) : undefined,
  );
  const spans = tickets.flatMap(({ runSpans }) => runSpans ?? []);
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const from = (first + index) * WEEK + FIRST_MONDAY;
    const ofWeek = byWeek.get(first + index) ?? [];
    const isMeasured = ofWeek.length > 0 && ofWeek.every(({ runSpans }) => runSpans !== null);
    return {
      monday: new Date(from).toISOString().slice(0, 10),
      ...totalsOf(ofWeek),
      runsInFlight: peakIn(spans, from, isMeasured),
    };
  });
}

function highestInFlightOf(tickets: Ticket[]): Figure {
  const peaks = weeksOf(tickets)
    .map(({ runsInFlight }) => runsInFlight)
    .filter((peak) => peak !== null);
  return { figure: peaks.length > 0 ? Math.max(...peaks) : null, isAtLeast: false };
}

function timeToMergeOf(tickets: Ticket[]): RangeView["timeToMerge"] {
  const spent = tickets
    .filter(isMerged)
    .map(({ minutesSpent }) => minutesSpent)
    .filter((minutes) => minutes !== null);
  if (spent.length === 0) return null;
  const averages = TIME_PARTS.map((part) => [
    part,
    sum(spent.map((minutes) => minutes[part])) / spent.length,
  ]);
  return { tickets: spent.length, averageMinutes: Object.fromEntries(averages) as TimeSpent };
}

export const showRange: ShowRange = ({ tickets: all }, { repo: picked, last }) => {
  const ofRepo = all.filter(({ repo }) => picked === "all" || repo === picked);
  const start = last === "all" ? 0 : Math.max(0, ofRepo.length - last);
  const tickets = ofRepo.slice(start);
  const before = last === "all" ? [] : ofRepo.slice(Math.max(0, start - last), start);
  const compared = (figureIn: (some: Ticket[]) => Figure): Compared => ({
    ...figureIn(tickets),
    before: before.length > 0 ? figureIn(before) : null,
  });
  const shown = NUMBER_NAMES.filter((name) =>
    tickets.some(({ numbers }) => numbers[name] !== null),
  );
  return {
    totals: totalsOf(tickets),
    weeks: weeksOf(tickets),
    highestInFlight: compared(highestInFlightOf),
    numbers: shown.map((name) => ({
      name,
      ...compared((some) => figureOf(name, some, ({ numbers }) => numbers[name])),
    })),
    ticketsBefore: before.length,
    taskNumbers: taskNumbersOf(tickets),
    successRates: TASK_NAMES.map((task) => ({
      task,
      ...compared((some) => successRateOf(some, task)),
    })),
    taskModels: TASK_NAMES.map((task) => ({
      task,
      models: [...new Set(tickets.flatMap(({ tasks }) => tasks[task].models))].toSorted(),
    })),
    timeToMerge: timeToMergeOf(tickets),
    tickets,
  };
};
