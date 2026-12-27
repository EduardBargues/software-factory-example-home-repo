import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const NOT_BUILT = { expectFailure: /not implemented/ };

test("when a merged PR's tests were scored, its record holds the scores", NOT_BUILT, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_tests_were_scored(scenario, {
    coverage: "99.29",
    mutation_score: "100",
    changed_mutation_score: "0",
  });
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, {
    coverage: 99.29,
    mutation_score: 100,
    changed_mutation_score: 0,
  });
});

test("when one score is missing, only that one is blank", NOT_BUILT, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "implement", { minutes: 4, dollars: 0.7 });
  given.the_tests_were_scored(scenario, { coverage: "99.29", mutation_score: "" });
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, {
    coverage: 99.29,
    mutation_score: null,
    changed_mutation_score: null,
  });
  then.the_record_said(scenario, { agent_minutes: 4, cost_usd: 0.7 });
});

test("when nothing was scored, the scores are blank", async (t) => {
  const scenario = given.a_merged_pr(t);
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, {
    coverage: null,
    mutation_score: null,
    changed_mutation_score: null,
  });
});

test("when a score is no percentage, it is blank", NOT_BUILT, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_tests_were_scored(scenario, {
    coverage: "great",
    mutation_score: "100.01",
    changed_mutation_score: "-1",
  });
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, {
    coverage: null,
    mutation_score: null,
    changed_mutation_score: null,
  });
});

test("when a PR closed unmerged, its scores are blank", NOT_BUILT, async (t) => {
  const scenario = given.a_pr_closed_unmerged(t);
  given.the_tests_were_scored(scenario, {
    coverage: "99.29",
    mutation_score: "86.25",
    changed_mutation_score: "68.57",
  });
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, {
    coverage: null,
    mutation_score: null,
    changed_mutation_score: null,
  });
});
