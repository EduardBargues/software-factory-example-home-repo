import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const cost = (figure: number | null, isAtLeast = false) => ({ figure, isAtLeast });
const NO_TOTALS = { merged: 0, closed: 0, stopsKnown: 0, withoutHuman: 0, cost: cost(0) };
const EMPTY_WEEK = { ...NO_TOTALS, runsInFlight: null };

test("when tickets finish in different weeks, each week from Monday to Sunday has its totals", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { finished_at: "2026-12-07T00:00:00Z", stops: 0, cost_usd: 1 },
    { finished_at: "2026-12-13T23:59:59Z", stops: 2, cost_usd: 2 },
    { finished_at: "2026-12-14T00:00:00Z", stops: 0, cost_usd: 4, cost_complete: false },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_weeks_are(scenario, [
    {
      ...EMPTY_WEEK,
      monday: "2026-12-07",
      merged: 2,
      stopsKnown: 2,
      withoutHuman: 1,
      cost: cost(3),
    },
    {
      ...EMPTY_WEEK,
      monday: "2026-12-14",
      merged: 1,
      stopsKnown: 1,
      withoutHuman: 1,
      cost: cost(4, true),
    },
  ]);
});

test("when nothing finished in a week, the week is there and empty", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { finished_at: "2026-12-08T00:00:00Z" },
    { finished_at: "2026-12-22T00:00:00Z" },
  ]);
  await when.the_range_is_shown(scenario);
  const busy = { ...EMPTY_WEEK, merged: 1, stopsKnown: 1, withoutHuman: 1, cost: cost(1) };
  then.the_weeks_are(scenario, [
    { ...busy, monday: "2026-12-07" },
    { ...EMPTY_WEEK, monday: "2026-12-14" },
    { ...busy, monday: "2026-12-21" },
  ]);
});

test("when no ticket is in the range, there are no weeks", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  await when.the_range_is_shown(scenario, { last: 0 });
  then.the_weeks_are(scenario, []);
  then.the_totals_are(scenario, NO_TOTALS);
});

test("when a PR closed unmerged, it didn't go through, but its cost counts", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { stops: 0, cost_usd: 1 },
    { stops: 0, cost_usd: 2, outcome: "closed" },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_totals_are(scenario, {
    merged: 1,
    closed: 1,
    stopsKnown: 2,
    withoutHuman: 1,
    cost: cost(3),
  });
});

test("when a record lacks its stops, the ticket isn't counted as going through", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ stops: null }, { stops: 1 }]);
  await when.the_range_is_shown(scenario);
  then.the_totals_are(scenario, { merged: 2, stopsKnown: 1, withoutHuman: 0 });
});

test("when no ticket has a cost, the total cost is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ cost_usd: null, cost_complete: false }]);
  await when.the_range_is_shown(scenario);
  then.the_totals_are(scenario, { cost: cost(null) });
});
