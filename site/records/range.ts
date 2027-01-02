import { NUMBER_NAMES, TASK_NAMES, TASK_NUMBER_NAMES, TIME_PARTS } from "./load.ts";
import type {
  ChildRepo,
  LoadedRecords,
  NumberName,
  TaskName,
  TaskNumberName,
  TaskNumbers,
  Ticket,
  TimeSpent,
} from "./load.ts";

export type Range = { repo: ChildRepo | "all"; last: number | "all" };

export type Figure = { figure: number | null; isAtLeast: boolean };

export type NumberView = Figure & { name: NumberName; before: Figure | null };

export type TaskNumberView = {
  name: TaskNumberName;
  byTask: (Figure & { task: TaskName })[];
};

export type TaskRateName = "success_rate";

export type TaskRateView = {
  name: TaskRateName;
  byTask: (Figure & { task: TaskName; before: Figure | null })[];
};

export type Totals = {
  merged: number;
  closed: number;
  stopsKnown: number;
  withoutHuman: number;
  cost: Figure;
};

export type Week = Totals & { monday: string };

export type RangeView = {
  totals: Totals;
  weeks: Week[];
  numbers: NumberView[];
  ticketsBefore: number;
  taskNumbers: TaskNumberView[];
  taskRates: TaskRateView[];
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

type Share = { part: number; whole: number };

const TASK_RATES: Record<TaskRateName, (numbers: TaskNumbers["numbers"]) => Share | null> = {
  success_rate: ({ runs, failed_runs }) =>
    runs === null || failed_runs === null ? null : { part: runs - failed_runs, whole: runs },
};

const TASK_RATE_NAMES = Object.keys(TASK_RATES) as TaskRateName[];

function rateOf(name: TaskRateName, tickets: Ticket[], task: TaskName): Figure {
  const shares = tickets
    .map(({ tasks }) => TASK_RATES[name](tasks[task].numbers))
    .filter((share) => share !== null);
  const whole = sum(shares.map((share) => share.whole));
  const part = sum(shares.map((share) => share.part));
  return { figure: whole > 0 ? (part / whole) * 100 : null, isAtLeast: false };
}

function taskRatesOf(tickets: Ticket[], before: Ticket[]): TaskRateView[] {
  const views = TASK_RATE_NAMES.map((name) => ({
    name,
    byTask: TASK_NAMES.map((task) => ({
      task,
      ...rateOf(name, tickets, task),
      before: before.length > 0 ? rateOf(name, before, task) : null,
    })),
  }));
  return views.filter(({ byTask }) => byTask.some(({ figure }) => figure !== null));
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

function weeksOf(tickets: Ticket[]): Week[] {
  const byWeek = Map.groupBy(tickets, weekOf);
  const [first = 0, last = -1] = [tickets.at(0), tickets.at(-1)].map((ticket) =>
    ticket ? weekOf(ticket) : undefined,
  );
  return Array.from({ length: last - first + 1 }, (_, index) => ({
    monday: new Date((first + index) * WEEK + FIRST_MONDAY).toISOString().slice(0, 10),
    ...totalsOf(byWeek.get(first + index) ?? []),
  }));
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
  const shown = NUMBER_NAMES.filter((name) =>
    tickets.some(({ numbers }) => numbers[name] !== null),
  );
  return {
    totals: totalsOf(tickets),
    weeks: weeksOf(tickets),
    numbers: shown.map((name) => ({
      name,
      ...figureOf(name, tickets, ({ numbers }) => numbers[name]),
      before: before.length > 0 ? figureOf(name, before, ({ numbers }) => numbers[name]) : null,
    })),
    ticketsBefore: before.length,
    taskNumbers: taskNumbersOf(tickets),
    taskRates: taskRatesOf(tickets, before),
    taskModels: TASK_NAMES.map((task) => ({
      task,
      models: [...new Set(tickets.flatMap(({ tasks }) => tasks[task].models))].toSorted(),
    })),
    timeToMerge: timeToMergeOf(tickets),
    tickets,
  };
};
