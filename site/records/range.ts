import { NUMBER_NAMES } from "./load.ts";
import type { ChildRepo, LoadedRecords, NumberName, Ticket } from "./load.ts";

export type Range = { repo: ChildRepo | "all"; last: number | "all" };

export type NumberView = {
  name: NumberName;
  figure: number | null;
  isAtLeast: boolean;
  byRepo: { repo: ChildRepo; figure: number | null; isAtLeast: boolean }[];
};

export type RangeView = {
  merged: number;
  closed: number;
  numbers: NumberView[];
  tickets: Ticket[];
};

export type ShowRange = (records: LoadedRecords, range: Range) => RangeView;

type Figure = { figure: number | null; isAtLeast: boolean };

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const mergedIn = (tickets: Ticket[]): number =>
  tickets.filter(({ outcome }) => outcome === "merged").length;

function figureOf(name: NumberName, tickets: Ticket[]): Figure {
  const values = tickets.map(({ numbers }) => numbers[name]).filter((value) => value !== null);
  const isCost = name === "cost_usd";
  const over = isCost ? mergedIn(tickets) : values.length;
  const figure = over > 0 && values.length > 0 ? sum(values) / over : null;
  const isAtLeast = isCost && figure !== null && tickets.some(({ costComplete }) => !costComplete);
  return { figure, isAtLeast };
}

export const showRange: ShowRange = ({ tickets: all }, { repo: picked, last }) => {
  const ofRepo = all.filter(({ repo }) => picked === "all" || repo === picked);
  const tickets = last === "all" ? ofRepo : ofRepo.slice(Math.max(0, ofRepo.length - last));
  const repos = [...new Set(tickets.map(({ repo }) => repo))].toSorted();
  const shown = NUMBER_NAMES.filter((name) =>
    tickets.some(({ numbers }) => numbers[name] !== null),
  );
  const merged = mergedIn(tickets);
  return {
    merged,
    closed: tickets.length - merged,
    numbers: shown.map((name) => ({
      name,
      ...figureOf(name, tickets),
      byRepo: repos.map((repo) => {
        const ofThisRepo = tickets.filter((ticket) => ticket.repo === repo);
        return { repo, ...figureOf(name, ofThisRepo) };
      }),
    })),
    tickets,
  };
};
