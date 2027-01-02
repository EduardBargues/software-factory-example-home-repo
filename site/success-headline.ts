import type { RangeView } from "./records/interface.ts";

export function successHeadline(
  rates: RangeView["successRates"],
  format: (figure: number) => string,
): [answer: string, note: string] | null {
  const known = rates.flatMap(({ task, figure }) => (figure === null ? [] : [{ task, figure }]));
  const [weakest] = known.toSorted((one, other) => one.figure - other.figure);
  if (!weakest) return null;
  return weakest.figure === 100
    ? ["Every task", "that ran gives a usable result in every run"]
    : [weakest.task, `succeeds least, in ${format(weakest.figure)} of its runs`];
}
