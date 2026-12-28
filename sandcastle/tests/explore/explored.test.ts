import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when the ticket is clear", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.another_ticket_will_be_open(scenario, 7, "Export orders as CSV");
  given.a_pull_request_will_be_open(scenario, 8, "Bump the linter");
  given.the_agent_will_conclude(scenario, "easy-call");
  await when.the_ticket_is_explored(scenario);
  then.the_agent_was_given_the_ticket(scenario, "Poll each repo once");
  then.the_agent_was_given_the_other_tickets(scenario, "#7 (open) Export orders as CSV");
  then.it_was_explored_with_the_whole_report(scenario, "easy-call");
  then.the_ticket_got_one_comment_with(
    scenario,
    "VERDICT: easy-call",
    "implement starts on its own",
  );
  then.the_ticket_carries_only(
    scenario,
    "agent:explore",
    "agent:implement",
    "sf:github",
    "verdict:easy-call",
  );
});

test("when the ticket is clear and its one-way door is approved", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_call_it_easy_with_a_one_way_door(scenario, "rename approved in the ticket");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "easy-call");
  then.the_ticket_got_one_comment_with(
    scenario,
    "**one-way** — rename approved in the ticket",
    "implement starts on its own",
  );
  then.the_ticket_carries_only(
    scenario,
    "agent:explore",
    "agent:implement",
    "sf:github",
    "verdict:easy-call",
  );
});

test("when the ticket is clear but touches a protected path", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_call_it_easy_touching(
    scenario,
    "src/app/poll.py:14-21",
    ".github/workflows/ci.yml:3-9",
  );
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "easy-call");
  then.the_ticket_got_one_comment_with(
    scenario,
    "VERDICT: easy-call",
    "a human has to build this: it touches a protected path (`.github/workflows/ci.yml:3-9`)",
  );
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:easy-call");
});

test("when the ticket needs a decision", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_conclude(scenario, "needs-a-human");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "needs-a-human");
  then.the_ticket_got_one_comment_with(
    scenario,
    "VERDICT: needs-a-human",
    "`agent:grill-with-docs`",
  );
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:needs-a-human");
});

test("when the agent lacks something it needs", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_conclude(scenario, "blocked");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "blocked");
  then.the_ticket_got_one_comment_with(scenario, "VERDICT: blocked", "`agent:explore`");
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:blocked");
});

test("when the ticket was explored before", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_ticket_will_carry(scenario, "sf:github", "verdict:blocked");
  given.the_agent_will_conclude(scenario, "easy-call");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "easy-call");
  then.the_ticket_got_one_comment_with(scenario, "VERDICT: easy-call");
  then.the_ticket_carries_only(
    scenario,
    "agent:explore",
    "agent:implement",
    "sf:github",
    "verdict:easy-call",
  );
});

test("when the ticket that blocked it is closed", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  const blocker = { repo: "acme/shop", number: 7 };
  given.the_ticket_will_be_blocked_by(scenario, blocker);
  given.the_blocker_will_be_closed(scenario, blocker);
  given.the_agent_will_conclude(scenario, "easy-call");
  await when.the_ticket_is_explored(scenario);
  then.it_was_explored_with_the_whole_report(scenario, "easy-call");
  then.the_ticket_got_one_comment_with(scenario, "VERDICT: easy-call");
});

test("when the agent starts, it gets the cloud settings for explore", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  await when.the_ticket_is_explored(scenario);
  then.the_agent_ran_with(scenario, {
    model: "claude-haiku-5-5",
    permissionMode: "plan",
    allowedTools: ["Read", "Grep", "Glob", "Skill"],
    deniedTools: ["Bash", "Edit", "Write", "WebFetch", "WebSearch", "NotebookEdit"],
    maxTurns: 40,
  });
});
