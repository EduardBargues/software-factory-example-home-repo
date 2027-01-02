import { DAY, NUMBER_NAMES, TASK_NAMES, TASK_NUMBER_NAMES, TIME_PARTS } from "./load.ts";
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

export type Week = Totals & { monday: string };

export type PeakWeek = { monday: string; peak: number | null };

export type RangeView = {
  totals: Totals;
  weeks: Week[];
  runsInFlight: PeakWeek[];
  highestInFlight: Compared;
  numbers: NumberView[];
  ticketsBefore: number;
  taskNumbers: TaskNumberView[];
  successRates: (Compared & { task: TaskName })[];
  defectRate: Compared;
  taskModels: { task: TaskName; models: string[] }[];
  timeToMerge: { tickets: number; averageMinutes: TimeSpent } | null;
  tickets: Ticket[];
};

export type ShowRange = (records: LoadedRecords, range: Range) => RangeView;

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

function defectRateOf(tickets: Ticket[]): Figure {
  const merged = tickets.filter(isMerged);
  const known = merged.every(({ causedBug }) => causedBug !== null);
  const defects = merged.filter(({ causedBug }) => causedBug).length;
  const figure = known && merged.length > 0 ? (defects / merged.length) * 100 : null;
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

const weekAt = (moment: number): number => Math.floor((moment - FIRST_MONDAY) / WEEK);

const weekOf = ({ finishedAt }: Ticket): number => weekAt(Date.parse(finishedAt));

const startOf = (week: number): number => week * WEEK + FIRST_MONDAY;

const mondayOf = (week: number): string => new Date(startOf(week)).toISOString().slice(0, 10);

function everyWeekAcross(weeks: number[]): number[] {
  if (weeks.length === 0) return [];
  const first = Math.min(...weeks);
  return Array.from({ length: Math.max(...weeks) - first + 1 }, (_, index) => first + index);
}

const keptRunTimes = (tickets: Ticket[]): boolean =>
  tickets.every(({ runSpans }) => runSpans !== null);

function weeksOf(tickets: Ticket[]): Week[] {
  const byWeek = Map.groupBy(tickets, weekOf);
  return everyWeekAcross([...byWeek.keys()]).map((week) => ({
    monday: mondayOf(week),
    ...totalsOf(byWeek.get(week) ?? []),
  }));
}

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

function runsInFlightOf(tickets: Ticket[]): PeakWeek[] {
  const byWeek = Map.groupBy(tickets, weekOf);
  const spans = tickets.flatMap(({ runSpans }) => runSpans ?? []);
  const weeksRunIn = spans.flatMap(({ startedAt, finishedAt }) => [
    weekAt(startedAt),
    weekAt(finishedAt - 1),
  ]);
  return everyWeekAcross([...byWeek.keys(), ...weeksRunIn]).map((week) => {
    const ofWeek = byWeek.get(week) ?? [];
    const isMeasured = ofWeek.length > 0 && keptRunTimes(ofWeek);
    return { monday: mondayOf(week), peak: peakIn(spans, startOf(week), isMeasured) };
  });
}

function highestInFlightOf(tickets: Ticket[]): Figure {
  const peaks = runsInFlightOf(tickets)
    .map(({ peak }) => peak)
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
  const inFlight = compared(highestInFlightOf);
  const shown = NUMBER_NAMES.filter((name) =>
    tickets.some(({ numbers }) => numbers[name] !== null),
  );
  return {
    totals: totalsOf(tickets),
    weeks: weeksOf(tickets),
    runsInFlight: runsInFlightOf(tickets),
    highestInFlight: keptRunTimes([...before, ...tickets])
      ? inFlight
      : { ...inFlight, before: null },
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
    defectRate: compared(defectRateOf),
    taskModels: TASK_NAMES.map((task) => ({
      task,
      models: [...new Set(tickets.flatMap(({ tasks }) => tasks[task].models))].toSorted(),
    })),
    timeToMerge: timeToMergeOf(tickets),
    tickets,
  };
};
