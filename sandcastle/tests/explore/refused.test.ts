import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when the ticket does not exist", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_not_exist(scenario);
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, "ticket #12 was not found in acme/shop");
  then.the_ticket_got_no_comment(scenario);
});

test("when the ticket is closed", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_be_closed(scenario);
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, "ticket #12 is closed");
  then.the_ticket_got_no_comment(scenario);
});

test("when another open ticket blocks it", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  const blocker = { repo: "acme/shop", number: 7 };
  given.the_ticket_will_be_blocked_by(scenario, blocker);
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, "ticket #12 is blocked by acme/shop#7");
  then.the_ticket_got_no_comment(scenario);
});
