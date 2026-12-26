import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when the agent's report contradicts itself", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_contradict_itself(scenario);
  await when.the_ticket_is_explored(scenario);
  then.it_failed(scenario, {
    reason: "invalid-report",
    errors: ["verdict.value: easy-call contradicts readiness.ready=false"],
  });
  then.the_ticket_got_no_comment(scenario);
});

test("when the agent calls a ticket easy but leaves a risk for a human", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_call_it_easy_with_a_risk(scenario, "Which repo does a bare #42 mean?");
  await when.the_ticket_is_explored(scenario);
  then.it_failed(scenario, {
    reason: "invalid-report",
    errors: ["verdict.value: easy-call contradicts a non-empty risks list"],
  });
  then.the_ticket_got_no_comment(scenario);
});

test("when GitHub fails", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.github_will_fail(scenario, "503 Service Unavailable");
  await when.the_ticket_is_explored(scenario);
  then.it_failed(scenario, { reason: "github-failed", error: "503 Service Unavailable" });
  then.the_ticket_got_no_comment(scenario);
});

test("when GitHub refuses to start implement", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.the_agent_will_conclude(scenario, "easy-call");
  given.github_will_refuse_the_label(scenario, "agent:implement");
  await when.the_ticket_is_explored(scenario);
  then.it_failed(scenario, { reason: "github-failed", error: "403 Resource not accessible" });
  then.the_ticket_carries_only(scenario, "agent:explore", "sf:github", "verdict:easy-call");
});

test("when Claude fails", async (t) => {
  const scenario = given.an_open_ticket_will_be_explored(t);
  given.claude_will_fail(scenario, "usage limit reached");
  await when.the_ticket_is_explored(scenario);
  then.it_failed(scenario, { reason: "claude-failed", error: "usage limit reached" });
  then.the_ticket_got_no_comment(scenario);
});
