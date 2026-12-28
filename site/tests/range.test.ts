import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when all repos are shown, their tickets are merged into one list by finish time", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { finished_at: "2026-12-01T10:00:00Z" },
    { finished_at: "2026-12-03T10:00:00Z" },
  ]);
  given.a_repo_with_records(scenario, "acme/bot", [{ finished_at: "2026-12-02T10:00:00Z" }]);
  await when.the_range_is_shown(scenario);
  then.the_prs_are(scenario, ["acme/shop/pull/1", "acme/bot/pull/1", "acme/shop/pull/2"]);
});

test("when one repo is picked, only its tickets are shown", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ stops: 4 }]);
  given.a_repo_with_records(scenario, "acme/bot", [{ stops: 2 }]);
  await when.the_range_is_shown(scenario, { repo: "acme/bot" });
  then.the_prs_are(scenario, ["acme/bot/pull/1"]);
  then.the_figure_is(scenario, "stops", 2);
  then.the_figures_by_repo_are(scenario, "stops", { "acme/bot": 2 });
});

test("when the last 2 tickets are picked, the figures cover only those", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ stops: 9 }, { stops: 1 }, { stops: 2 }]);
  await when.the_range_is_shown(scenario, { last: 2 });
  then.the_prs_are(scenario, ["acme/shop/pull/2", "acme/shop/pull/3"]);
  then.the_figure_is(scenario, "stops", 1.5);
});

test("when the last tickets of all repos are picked, they are counted across the repos", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { finished_at: "2026-12-01T10:00:00Z" },
    { finished_at: "2026-12-04T10:00:00Z" },
  ]);
  given.a_repo_with_records(scenario, "acme/bot", [
    { finished_at: "2026-12-02T10:00:00Z" },
    { finished_at: "2026-12-03T10:00:00Z" },
  ]);
  await when.the_range_is_shown(scenario, { last: 2 });
  then.the_prs_are(scenario, ["acme/bot/pull/2", "acme/shop/pull/2"]);
});

test("when the range is longer than the history, it goes back to the first record", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}]);
  await when.the_range_is_shown(scenario, { last: 30 });
  then.the_prs_are(scenario, ["acme/shop/pull/1", "acme/shop/pull/2"]);
});

test("when the range changes, the same loaded records are shown again", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ stops: 3 }, { stops: 1 }]);
  await when.the_range_is_shown(scenario, { last: 1 });
  then.the_figure_is(scenario, "stops", 1);
  await when.the_range_is_shown(scenario, { last: "all" });
  then.the_figure_is(scenario, "stops", 2);
});

test("when the range is empty, no number is shown", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  await when.the_range_is_shown(scenario, { last: 0 });
  then.the_prs_are(scenario, []);
  then.the_number_is_left_out(scenario, "cost_usd");
});

test("when tickets are shown, each links to its ticket and its PR", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ ticket: 7, pr: 9 }]);
  await when.the_range_is_shown(scenario);
  then.the_tickets_link_to(scenario, ["acme/shop/issues/7"]);
  then.the_prs_are(scenario, ["acme/shop/pull/9"]);
});
