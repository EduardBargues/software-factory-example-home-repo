import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when the ticket is clear", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_conclude(scenario, "easy-call");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "easy-call");
  then.the_ticket_got_one_comment_with(scenario, "VERDICT: easy-call");
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:easy-call");
});

test("when the ticket needs a decision", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_conclude(scenario, "needs-a-human");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "needs-a-human");
  then.the_ticket_got_one_comment_with(scenario, "VERDICT: needs-a-human");
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:needs-a-human");
});

test("when the agent lacks something it needs", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_conclude(scenario, "blocked");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "blocked");
  then.the_ticket_got_one_comment_with(scenario, "VERDICT: blocked");
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:blocked");
});

test("when the ticket was explored before", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_carry(scenario, "sf:github", "verdict:blocked");
  given.the_agent_will_conclude(scenario, "easy-call");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "easy-call");
  then.the_ticket_got_one_comment_with(scenario, "VERDICT: easy-call");
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:easy-call");
});
