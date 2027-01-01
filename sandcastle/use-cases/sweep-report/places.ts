import { LOCATION } from "./shape.ts";
import type { SweepReport, Swept } from "./shape.ts";

export type Place = { index: number; file: string; start: number; end: number };

export const placesOf = ({ comments }: SweepReport): Place[] =>
  comments.map(({ location: written }, index) => {
    const [, file = "", start, end = start] = LOCATION.exec(written) ?? [];
    return { index, file, start: Number(start), end: Number(end) };
  });

export function rangeErrors(places: Place[]): string[] {
  const backwards = places
    .filter(({ start, end }) => start < 1 || end < start)
    .map(
      ({ index }) =>
        `comments[${index}].location: a line range must start at 1 or later and not end before it starts`,
    );
  const inOrder = places.toSorted((a, b) => a.start - b.start);
  const overlapping = inOrder.flatMap((place, i) => {
    const previous = inOrder[i - 1];
    if (!previous || place.start > previous.end) return [];
    return [
      `comments[${place.index}].location: overlaps comments[${previous.index}]: every inventory line belongs to exactly one comment`,
    ];
  });
  return [...backwards, ...overlapping];
}

export function inventoryErrors(
  { comments }: SweepReport,
  places: Place[],
  { sweptFile, commentLines }: Swept,
): string[] {
  const elsewhere = places
    .filter(({ file }) => file !== sweptFile)
    .map(
      ({ index }) =>
        `comments[${index}].location: ${comments[index]?.location} is not in the swept file ${sweptFile}`,
    );
  const covered = places.reduce((lines, { start, end }) => lines + end - start + 1, 0);
  if (covered === commentLines) return elsewhere;
  return [
    ...elsewhere,
    `comments: cover ${covered} lines, but the base baseline lists ${commentLines} comment lines in ${sweptFile}`,
  ];
}
