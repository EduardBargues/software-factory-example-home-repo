import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const NO_RUNS = { explore: null, implement: null, review: null, retro: null };

test("when a task ran, its success rate is the share of its runs that didn't fail", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "implement", [
    { task: { runs: 1, failed_runs: 0 } },
    { ticket: { cost_complete: false }, task: { runs: 3, failed_runs: 1 } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_success_rates_are(scenario, { ...NO_RUNS, implement: 75 });
  then.no_success_rate_is_at_least(scenario);
  then.the_success_rates_before_are(scenario, NO_RUNS);
});

test("when earlier tickets exist, each task's success rate is compared with as many of them", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "review", [
    { task: { runs: 4, failed_runs: 4 } },
    { task: { runs: 2, failed_runs: 1 } },
    { task: { runs: 2, failed_runs: 0 } },
  ]);
  await when.the_range_is_shown(scenario, { last: 1 });
  then.the_success_rates_are(scenario, { ...NO_RUNS, review: 100 });
  then.the_success_rates_before_are(scenario, { ...NO_RUNS, review: 50 });
});

test("when one repo is picked, the success rate counts only its tickets", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "implement", [
    { task: { runs: 2, failed_runs: 1 } },
  ]);
  given.a_repo_where_a_task_ran(scenario, "acme/blog", "implement", [
    { task: { runs: 2, failed_runs: 0 } },
  ]);
  await when.the_range_is_shown(scenario, { repo: "acme/shop" });
  then.the_success_rates_are(scenario, { ...NO_RUNS, implement: 50 });
});

test("when a ticket lacks a task's runs or failed runs, it is left out of the rate", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "explore", [
    { task: { runs: 5, failed_runs: undefined } },
    { task: { runs: undefined, failed_runs: 3 } },
    { task: { runs: 2, failed_runs: 1 } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_success_rates_are(scenario, { ...NO_RUNS, explore: 50 });
});

test("when a ticket has more failed runs than runs, its failed runs are all its runs", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "implement", [
    { task: { runs: 1, failed_runs: 3 } },
    { task: { runs: 1, failed_runs: 0 } },
  ]);
  given.a_repo_where_a_task_ran(scenario, "acme/blog", "review", [
    { task: { runs: 0, failed_runs: 2 } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_success_rates_are(scenario, { ...NO_RUNS, implement: 25, review: 0 });
});

test("when a task failed a run in thousands, its success rate doesn't round up to 100%", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "explore", [
    { task: { runs: 3000, failed_runs: 1 } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_success_rates_are(scenario, { ...NO_RUNS, explore: 99.9 });
});

test("when no record has a task's runs, every success rate is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  await when.the_range_is_shown(scenario);
  then.the_success_rates_are(scenario, NO_RUNS);
});
