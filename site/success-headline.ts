import { SUCCESS_RATE } from "./labels.ts";
import type { RangeView } from "./records/interface.ts";

export function successHeadline(
  rates: RangeView["successRates"],
): [answer: string, note: string] | null {
  const known = rates.flatMap(({ task, figure }) => (figure === null ? [] : [{ task, figure }]));
  const [weakest] = known.toSorted((one, other) => one.figure - other.figure);
  if (!weakest) return null;
  if (weakest.figure === 100) {
    return ["Every task", "that ran gives a usable result in every run"];
  }
  const tied = known.filter(({ figure }) => figure === weakest.figure).map(({ task }) => task);
  const [verb, whose] = tied.length === 1 ? ["succeeds", "its"] : ["succeed", "their"];
  return [
    tied.join(", "),
    `${verb} least, in ${SUCCESS_RATE.format(weakest.figure)} of ${whose} runs`,
  ];
}
