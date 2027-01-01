import { leakErrors } from "./leaks.ts";
import { inventoryErrors, placesOf, rangeErrors } from "./places.ts";
import { shape } from "./shape.ts";
import type { CheckedSweepReport, SweepReport, Swept } from "./shape.ts";

export { sweepJsonSchema } from "./shape.ts";
export type { CheckedSweepReport, SweepReport, SweptComment, Swept } from "./shape.ts";

function issueErrors({ comments }: SweepReport): string[] {
  const firsts = new Map<number, { index: number; title: string; action: string }>();
  return comments.flatMap((swept, index) => {
    if (swept.category !== "Excuse") return [];
    const { number, title, action } = swept.issue;
    const first = firsts.get(number);
    if (!first) firsts.set(number, { index, title, action });
    if (!first || (first.title === title && first.action === action)) return [];
    return [
      `comments[${index}].issue: describes #${number} differently from comments[${first.index}]`,
    ];
  });
}

const fieldOf = (path: readonly PropertyKey[]): string =>
  path
    .map((key, i) => (typeof key === "number" ? `[${key}]` : `${i ? "." : ""}${String(key)}`))
    .join("") || "(report)";

function parsed(answer: string): { data: unknown } | { errors: string[] } {
  try {
    return { data: JSON.parse(answer) };
  } catch (error) {
    return { errors: [`the agent output is not valid JSON (${(error as Error).message})`] };
  }
}

export function checkReport(answer: string, swept: Swept): CheckedSweepReport {
  const json = parsed(answer);
  if ("errors" in json) return json;
  const { data: report, error } = shape.safeParse(json.data);
  if (error) {
    return { errors: error.issues.map(({ path, message }) => `${fieldOf(path)}: ${message}`) };
  }
  const places = placesOf(report);
  const inconsistencies = [...rangeErrors(places), ...issueErrors(report)];
  if (inconsistencies.length > 0) return { errors: inconsistencies };
  const errors = [
    ...inventoryErrors(report, places, swept),
    ...leakErrors(report, swept.localFolders),
  ];
  return errors.length > 0 ? { errors } : { report };
}

export const adrsNamedIn = ({ comments }: SweepReport): { field: string; adr: string }[] =>
  comments.flatMap((swept, index) =>
    swept.category === "Rationale" && swept.destination.kind === "adr"
      ? [{ field: `comments[${index}].destination.ref`, adr: swept.destination.ref }]
      : [],
  );
