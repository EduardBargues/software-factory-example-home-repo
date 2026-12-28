import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const exactly = (figure: number | null) => ({ figure, isAtLeast: false });

test("when earlier tickets exist, each number is compared with as many of them", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { stops: 100 },
    { stops: 4, cost_usd: 3, coverage: null, cost_complete: false },
    { stops: 2, cost_usd: 2, coverage: null },
    { stops: 1 },
    { stops: 0 },
  ]);
  await when.the_range_is_shown(scenario, { last: 2 });
  then.the_figure_is(scenario, "stops", 0.5);
  then.the_tickets_before_are(scenario, 2);
  then.the_figures_before_are(scenario, {
    stops: exactly(3),
    cost_usd: { figure: 2.5, isAtLeast: true },
    coverage: exactly(null),
  });
});

test("when fewer earlier tickets exist, the comparison uses those there are", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ stops: 5 }, { stops: 1 }, { stops: 0 }]);
  await when.the_range_is_shown(scenario, { last: 2 });
  then.the_tickets_before_are(scenario, 1);
  then.the_figures_before_are(scenario, { stops: exactly(5) });
});

for (const last of [2, 3, "all"] as const) {
  test(`when the range is ${last} and covers every ticket, there is no comparison`, async () => {
    const scenario = given.no_child_repos();
    given.a_repo_with_records(scenario, "acme/shop", [{}, {}]);
    await when.the_range_is_shown(scenario, { last });
    then.the_tickets_before_are(scenario, 0);
    then.the_figures_before_are(scenario, { stops: null, cost_usd: null });
  });
}

test("when one repo is picked, it is compared only with its own earlier tickets", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ stops: 3 }, { stops: 1 }]);
  given.a_repo_with_records(scenario, "acme/bot", [{ stops: 9 }, { stops: 9 }]);
  await when.the_range_is_shown(scenario, { repo: "acme/shop", last: 1 });
  then.the_figures_before_are(scenario, { stops: exactly(3) });
});

test("when the earlier merged tickets have no cost, their cost is missing, not zero", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ cost_usd: null }, { cost_usd: 2 }]);
  await when.the_range_is_shown(scenario, { last: 1 });
  then.the_figures_before_are(scenario, { cost_usd: exactly(null) });
});
