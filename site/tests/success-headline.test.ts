import assert from "node:assert/strict";
import { test } from "node:test";
import type { RangeView } from "../records/interface.ts";
import { successHeadline } from "../success-headline.ts";

type Figures = [
  explore: number | null,
  implement: number | null,
  review: number | null,
  retro: number | null,
];

const headlineOf = ([explore, implement, review, retro]: Figures): string[] | null => {
  const rates: RangeView["successRates"] = (
    [
      ["explore", explore],
      ["implement", implement],
      ["review", review],
      ["retro", retro],
    ] as const
  ).map(([task, figure]) => ({ task, figure, isAtLeast: false, before: null }));
  return successHeadline(rates, (figure) => `${Math.round(figure * 10) / 10}%`);
};

test("when one task succeeds less than the others, the headline names it", () => {
  assert.deepEqual(headlineOf([90, 100, 75, null]), [
    "review",
    "succeeds least, in 75% of its runs",
  ]);
});

test("when a task failed a run in thousands, the headline doesn't round it up to 100%", () => {
  assert.deepEqual(headlineOf([99.97, null, null, null]), [
    "explore",
    "succeeds least, in 99.9% of its runs",
  ]);
});

test("when several tasks succeed the least, the headline names them all", () => {
  assert.deepEqual(headlineOf([50, 100, 50, null]), [
    "explore, review",
    "succeed least, in 50% of their runs",
  ]);
});

test("when every run gave a usable result, the headline says every task does", () => {
  assert.deepEqual(headlineOf([100, 100, 100, 100]), [
    "Every task",
    "that ran gives a usable result in every run",
  ]);
});

test("when only some tasks ran, the headline speaks for those alone", () => {
  assert.deepEqual(headlineOf([null, 100, null, null]), [
    "Every task",
    "that ran gives a usable result in every run",
  ]);
});

test("when no task has a success rate, there is no headline", () => {
  assert.equal(headlineOf([null, null, null, null]), null);
});
