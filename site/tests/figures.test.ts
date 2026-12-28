import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when a PR closed unmerged, it adds to the cost but not to the merged count", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { cost_usd: 2 },
    { cost_usd: 3 },
    { cost_usd: 4, outcome: "closed" },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_counts_are(scenario, { merged: 2, closed: 1 });
  then.the_figure_is(scenario, "cost_usd", 4.5);
});

test("when nothing merged in the range, the cost of a merged ticket is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ cost_usd: 4, outcome: "closed" }]);
  await when.the_range_is_shown(scenario);
  then.the_figure_is(scenario, "cost_usd", null);
  then.the_tickets_show(scenario, "cost_usd", [4]);
});

test("when a ticket's cost is incomplete, the range's cost is at least the figure", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { cost_usd: 2 },
    { cost_usd: 1, cost_complete: false },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_figure_is_at_least(scenario, "cost_usd", 1.5);
  then.the_figure_is(scenario, "agent_minutes", 10);
});

test("when a number is blank, it is missing and left out of the average", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { coverage: 90 },
    { coverage: null },
    { coverage: 80 },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_tickets_show(scenario, "coverage", [90, null, 80]);
  then.the_figure_is(scenario, "coverage", 85);
});

test("when a number is zero, it counts in the average", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ stops: 0 }, { stops: 1 }]);
  await when.the_range_is_shown(scenario);
  then.the_figure_is(scenario, "stops", 0.5);
});

test("when an older record lacks a number, it is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { failed_runs: undefined },
    { failed_runs: 2 },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_tickets_show(scenario, "failed_runs", [null, 2]);
  then.the_figure_is(scenario, "failed_runs", 2);
});

test("when no record in the range has a number, the number is left out", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ mutation_score: null }]);
  await when.the_range_is_shown(scenario);
  then.the_number_is_left_out(scenario, "mutation_score");
  then.the_figure_is(scenario, "coverage", 90);
});

test("when all repos are shown, each number also has a figure per repo", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ coverage: 90 }, { coverage: 80 }]);
  given.a_repo_with_records(scenario, "acme/bot", [{ coverage: null }]);
  await when.the_range_is_shown(scenario);
  then.the_figure_is(scenario, "coverage", 85);
  then.the_figures_by_repo_are(scenario, "coverage", { "acme/shop": 85, "acme/bot": null });
});

test("when a repo's merged tickets have no cost, its cost is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ cost_usd: 3 }]);
  given.a_repo_with_records(scenario, "acme/bot", [{ cost_usd: null }]);
  await when.the_range_is_shown(scenario);
  then.the_figures_by_repo_are(scenario, "cost_usd", { "acme/shop": 3, "acme/bot": null });
});

test("when nothing merged and a cost is incomplete, the cost is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ outcome: "closed", cost_complete: false }]);
  await when.the_range_is_shown(scenario);
  then.the_figure_is(scenario, "cost_usd", null);
});

test("when the records have every number, all of them are shown in a fixed order", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  await when.the_range_is_shown(scenario);
  then.the_numbers_are(scenario, [
    "stops",
    "coverage",
    "mutation_score",
    "changed_mutation_score",
    "failed_runs",
    "agent_minutes",
    "cost_usd",
  ]);
});
