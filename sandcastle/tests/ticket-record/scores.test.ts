import assert from "node:assert/strict";
import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when a merged PR's tests were scored, its record holds the coverage", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_tests_were_scored(scenario, { coverage: "99.29" });
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, { coverage: 99.29 });
});

test("a record holds no mutation score, even when one is given", async (t) => {
  const scenario = given.a_merged_pr(t);
  const scores = { coverage: "99.29", mutation_score: "86.25", changed_mutation_score: "68.57" };
  given.the_tests_were_scored(scenario, scores);
  await when.the_ticket_is_recorded(scenario);
  assert.ok(scenario.recording?.result === "recorded");
  assert.equal("mutation_score" in scenario.recording.record, false);
  assert.equal("changed_mutation_score" in scenario.recording.record, false);
});

test("when nothing was scored, the coverage is blank", async (t) => {
  const scenario = given.a_merged_pr(t);
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, { coverage: null });
});

test("when the coverage is no percentage, it is blank", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_tests_were_scored(scenario, { coverage: "great" });
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, { coverage: null });
});

test("when a PR closed unmerged, its coverage is blank", async (t) => {
  const scenario = given.a_pr_closed_unmerged(t);
  given.the_tests_were_scored(scenario, { coverage: "99.29" });
  await when.the_ticket_is_recorded(scenario);
  then.the_recorded_scores_were(scenario, { coverage: null });
});
