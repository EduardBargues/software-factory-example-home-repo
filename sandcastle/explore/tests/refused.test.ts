import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when the repo is not supported", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_be_in_the_repo(scenario, "acme/unknown");
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, {
    reason: "unsupported-repo",
    supported: ["acme/shop", "acme/docs"],
  });
  then.the_ticket_got_no_comment(scenario);
});

test("when the ticket does not exist", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_not_exist(scenario);
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, { reason: "ticket-not-found" });
  then.the_ticket_got_no_comment(scenario);
});

test("when the ticket is closed", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_be_closed(scenario);
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, { reason: "ticket-closed" });
  then.the_ticket_got_no_comment(scenario);
});

test("when another open ticket blocks it", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  const blocker = { repo: "acme/shop", number: 7 };
  given.the_ticket_will_be_blocked_by(scenario, blocker);
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, { reason: "open-blockers", blockers: [blocker] });
  then.the_ticket_got_no_comment(scenario);
});

test("when the local factory owns the ticket", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_carry(scenario, "sf:local");
  await when.the_ticket_is_explored(scenario);
  then.it_was_refused(scenario, { reason: "owned-by-local-factory" });
  then.the_ticket_got_no_comment(scenario);
});

test("when the event has no ticket", { expectFailure: /not implemented/ }, (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_event_will_have_no_ticket(scenario);
  when.the_ticket_is_read_from_the_event(scenario);
  then.the_event_was_rejected(scenario, "the event has no ticket");
});
