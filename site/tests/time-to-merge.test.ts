import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const spent = (before_start: number, working: number, waiting: number, between_runs: number) => ({
  before_start,
  working,
  waiting_for_human: waiting,
  between_runs,
});

test("when merged tickets have their time, each part is averaged over them", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { elapsed_minutes: spent(100, 10, 40, 2) },
    { elapsed_minutes: spent(0, 20, 20, 0) },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_time_to_merge_is(scenario, { tickets: 2, averageMinutes: spent(50, 15, 30, 1) });
});

test("when a PR closed unmerged, its time isn't time to merge", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { elapsed_minutes: spent(1, 2, 3, 4) },
    { elapsed_minutes: spent(900, 900, 900, 900), outcome: "closed" },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_time_to_merge_is(scenario, { tickets: 1, averageMinutes: spent(1, 2, 3, 4) });
});

for (const [problem, elapsed] of [
  ["is missing", undefined],
  ["is blank", null],
  ["lacks a part", { before_start: 1, working: 2, waiting_for_human: 3 }],
] as const) {
  test(`when a ticket's time ${problem}, the ticket is left out of the average`, async () => {
    const scenario = given.no_child_repos();
    given.a_repo_with_records(scenario, "acme/shop", [
      { elapsed_minutes: elapsed },
      { elapsed_minutes: spent(1, 2, 3, 4) },
    ]);
    await when.the_range_is_shown(scenario);
    then.the_time_to_merge_is(scenario, { tickets: 1, averageMinutes: spent(1, 2, 3, 4) });
  });
}

test("when no ticket has its time, the time to merge is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  await when.the_range_is_shown(scenario);
  then.the_time_to_merge_is(scenario, null);
});
