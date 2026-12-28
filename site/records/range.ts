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

export const showRange: ShowRange = () => {
  throw new Error("not implemented");
};
