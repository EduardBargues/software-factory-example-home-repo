import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when a PR links a ticket", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_change(scenario, "src/app/poll.py");
  given.the_pr_will_link_the_ticket(scenario, "Poll each repo once");
  await when.the_review_is_prepared(scenario);
  then.it_was_prepared_for_the_agent(scenario, "cloud");
  then.the_agent_was_given_only_the_changes_to(scenario, "src/app/poll.py");
  then.the_agent_was_given_the_base(scenario);
  then.the_agent_was_given_the_tickets(scenario, "Poll each repo once");
});

test("when a PR links several tickets", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_link_the_ticket(scenario, "Poll each repo once");
  given.the_pr_will_link_the_ticket(scenario, "Export orders as CSV");
  await when.the_review_is_prepared(scenario);
  then.it_was_prepared_for_the_agent(scenario, "cloud");
  then.the_agent_was_given_the_tickets(scenario, "Poll each repo once", "Export orders as CSV");
});

test("when a PR links no ticket", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  await when.the_review_is_prepared(scenario);
  then.it_was_prepared_for_the_agent(scenario, "cloud");
  then.the_agent_was_told_there_is_no_ticket(scenario);
});

test("when a PR targets another PR's branch", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_target_the_branch_of_a_pr_that_changes(scenario, "src/app/orders.py");
  given.the_pr_will_change(scenario, "src/app/poll.py");
  await when.the_review_is_prepared(scenario);
  then.it_was_prepared_for_the_agent(scenario, "cloud");
  then.the_agent_was_given_only_the_changes_to(scenario, "src/app/poll.py");
  then.the_agent_was_given_the_base(scenario);
});

test("when a PR is already ready", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_be_ready(scenario);
  await when.the_review_is_prepared(scenario);
  then.it_was_prepared_for_the_agent(scenario, "cloud");
});

test("when the local factory reviews a PR it owns", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_carry(scenario, "sf:local");
  given.the_local_factory_will_review_it(scenario);
  await when.the_review_is_prepared(scenario);
  then.it_was_prepared_for_the_agent(scenario, "local");
});

test("when the local factory reviews a PR it does not own", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_local_factory_will_review_it(scenario);
  await when.the_review_is_prepared(scenario);
  then.it_was_prepared_for_the_agent(scenario, "local");
});
