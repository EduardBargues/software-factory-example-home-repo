import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const IDLE = { explore: 0, implement: 0, review: 0, retro: 0 };

test("when a range is shown, each number has a figure per task", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "review", [
    { task: { stops: 1, runs: 1, failed_runs: 0, agent_minutes: 4, cost_usd: 1 } },
    { task: { stops: 0, runs: 2, failed_runs: 1, agent_minutes: 8, cost_usd: 2 } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_task_numbers_are(scenario, [
    "stops",
    "runs",
    "failed_runs",
    "agent_minutes",
    "cost_usd",
  ]);
  then.the_figures_by_task_are(scenario, "stops", { ...IDLE, review: 0.5 });
  then.the_figures_by_task_are(scenario, "runs", { ...IDLE, review: 1.5 });
  then.the_figures_by_task_are(scenario, "failed_runs", { ...IDLE, review: 0.5 });
  then.the_figures_by_task_are(scenario, "agent_minutes", { ...IDLE, review: 6 });
  then.the_figures_by_task_are(scenario, "cost_usd", { ...IDLE, review: 1.5 });
  then.every_task_is_at_least(scenario, "cost_usd", false);
});

test("when the range is narrowed, the figures per task cover only its tickets", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "retro", [
    { task: { runs: 5, models: ["old"] } },
    { task: { runs: 1, models: ["new"] } },
  ]);
  await when.the_range_is_shown(scenario, { last: 1 });
  then.the_figures_by_task_are(scenario, "runs", { ...IDLE, retro: 1 });
  then.the_models_are(scenario, { explore: [], implement: [], review: [], retro: ["new"] });
});

test("when a task didn't run on a ticket, the ticket counts as zero", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "explore", [
    { task: { agent_minutes: 6 } },
    { task: {} },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_tickets_show_for(scenario, "explore", "agent_minutes", [6, 0]);
  then.the_figures_by_task_are(scenario, "agent_minutes", { ...IDLE, explore: 3 });
});

test("when a PR closed unmerged, its cost per task counts but it is no merged ticket", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "implement", [
    { task: { cost_usd: 2 } },
    { task: { cost_usd: 3 }, ticket: { outcome: "closed" } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_figures_by_task_are(scenario, "cost_usd", { ...IDLE, implement: 5 });
});

test("when a ticket's cost is incomplete, every task's cost is at least the figure", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "implement", [
    { task: { cost_usd: 2 }, ticket: { cost_complete: false } },
  ]);
  await when.the_range_is_shown(scenario);
  then.every_task_is_at_least(scenario, "cost_usd", true);
  then.every_task_is_at_least(scenario, "agent_minutes", false);
});

test("when a record lacks a number for a task, it is missing, not zero", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "review", [
    { task: { failed_runs: undefined } },
    { task: { failed_runs: 2 } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_tickets_show_for(scenario, "review", "failed_runs", [null, 2]);
  then.the_figures_by_task_are(scenario, "failed_runs", { ...IDLE, review: 2 });
});

test("when an older record has only the ticket's stops, they aren't given to any task", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "explore", [
    { task: { stops: undefined }, ticket: { stops: 1 } },
    { task: { stops: 3 }, ticket: { stops: 3 } },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_tickets_show(scenario, "stops", [1, 3]);
  then.the_tickets_show_for(scenario, "explore", "stops", [null, 3]);
  then.the_figures_by_task_are(scenario, "stops", { ...IDLE, explore: 3 });
});

for (const [problem, tasks] of [
  ["has no tasks", undefined],
  ["has null as its tasks", null],
  ["has none of the tasks", {}],
  ["has null for every task", { explore: null, implement: null, review: null, retro: null }],
] as const) {
  test(`when a record ${problem}, every number per task is left out`, async () => {
    const scenario = given.no_child_repos();
    given.a_repo_with_records(scenario, "acme/shop", [{ tasks }]);
    await when.the_range_is_shown(scenario);
    then.the_task_numbers_are(scenario, []);
    then.the_models_are(scenario, { explore: [], implement: [], review: [], retro: [] });
    then.the_figure_is(scenario, "stops", 0);
  });
}

test("when a task used several models, each is listed once, in order", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_where_a_task_ran(scenario, "acme/shop", "implement", [
    { task: { models: ["sonnet", "opus"] } },
    { task: { models: ["haiku", "opus"] } },
  ]);
  await when.the_range_is_shown(scenario);
  const implement = ["haiku", "opus", "sonnet"];
  then.the_models_are(scenario, { explore: [], implement, review: [], retro: [] });
});

test("when only one task of one ticket has a number, the number is shown", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, { tasks: { review: { runs: 2 } } }]);
  await when.the_range_is_shown(scenario);
  then.the_task_numbers_are(scenario, ["runs"]);
  then.the_figures_by_task_are(scenario, "runs", {
    explore: null,
    implement: null,
    review: 2,
    retro: null,
  });
});
