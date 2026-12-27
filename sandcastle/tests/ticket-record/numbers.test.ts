import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when a PR merges, its record sums the ticket's kept runs, the retro included", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 184, pr: 193, at: "2026-12-27T11:46:13Z" });
  given.a_kept_run(scenario, "explore", { minutes: 1.5, dollars: 0.0512 });
  given.a_kept_run(scenario, "implement", { minutes: 4, dollars: 0.7 });
  given.a_kept_run(scenario, "review", { minutes: 3.42, dollars: 0.7401 });
  given.a_kept_run(scenario, "retro", { minutes: 2.2, dollars: 1.6345 });
  await when.the_ticket_is_recorded(scenario);
  then.the_recording_ended_with(scenario, {
    ticket: 184,
    pr: 193,
    outcome: "merged",
    finished_at: "2026-12-27T11:46:13Z",
    agent_minutes: 11.1,
    cost_usd: 3.13,
    cost_complete: true,
  });
});

test("when a ticket is recorded, its record splits the numbers by task", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { minutes: 1, dollars: 0.1, tokens: [1, 2, 3, 4] });
  given.a_kept_run(scenario, "explore", { minutes: 2, dollars: 0.2, tokens: [10, 20, 30, 40] });
  given.a_kept_run(scenario, "review", { minutes: 3, dollars: 0.4, tokens: [5, 6, 7, 8] });
  given.a_kept_run(scenario, "retro", { minutes: 4, dollars: 1.6, tokens: [9, 8, 7, 6] });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_split_by_task(scenario, {
    explore: { runs: 2, agent_minutes: 3, cost_usd: 0.3, tokens: [11, 22, 33, 44] },
    implement: { runs: 0, agent_minutes: 0, cost_usd: 0, tokens: [0, 0, 0, 0] },
    review: { runs: 1, agent_minutes: 3, cost_usd: 0.4, tokens: [5, 6, 7, 8] },
    retro: { runs: 1, agent_minutes: 4, cost_usd: 1.6, tokens: [9, 8, 7, 6] },
  });
});

test("when a PR closes unmerged, its record says closed", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_pr_closed_unmerged(t);
  given.a_kept_run(scenario, "implement", { minutes: 4, dollars: 0.7 });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { outcome: "closed", agent_minutes: 4, cost_usd: 0.7 });
});

test("when a task ran more than once, every run counts", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { minutes: 1, dollars: 0.1 });
  given.a_kept_run(scenario, "explore", { minutes: 2, dollars: 0.2 });
  given.a_kept_run(scenario, "review", { minutes: 3, dollars: 0.4 });
  given.a_kept_run(scenario, "review", { minutes: 4, dollars: 0.8 });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { agent_minutes: 10, cost_usd: 1.5, cost_complete: true });
});

test("when other tickets have kept runs, they don't count", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 18, pr: 19 });
  given.a_kept_run(scenario, "implement", { minutes: 4, dollars: 0.7 });
  given.a_kept_run(scenario, "implement", { minutes: 5, dollars: 5, of: 184 });
  given.a_kept_run(scenario, "review", { minutes: 5, dollars: 5, of: 18 });
  given.a_kept_run(scenario, "explore", { minutes: 5, dollars: 5, of: 19 });
  given.an_artifact_that_is_no_run(scenario, "coverage-18");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { agent_minutes: 4, cost_usd: 0.7, cost_complete: true });
});

test("when tasks used several models, the record names each task's models once", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { model: "claude-haiku-5-5" });
  given.a_kept_run(scenario, "review", { model: "claude-sonnet-5-5" });
  given.a_kept_run(scenario, "review", { model: "claude-opus-5-6" });
  given.a_kept_run(scenario, "review", { model: "claude-sonnet-5-5" });
  await when.the_ticket_is_recorded(scenario);
  then.the_tasks_used(scenario, {
    explore: ["claude-haiku-5-5"],
    implement: [],
    review: ["claude-opus-5-6", "claude-sonnet-5-5"],
    retro: [],
  });
});

test("when a run has no cost, the record's cost is incomplete", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "implement", { minutes: 4, dollars: 0.7 });
  given.a_kept_run_without_a_cost(scenario, "retro", { minutes: 30 });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { agent_minutes: 34, cost_usd: 0.7, cost_complete: false });
});

test("when a run's artifact has expired, the record's cost is incomplete", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.an_expired_run(scenario, "explore");
  given.a_kept_run(scenario, "implement", { minutes: 4, dollars: 0.7 });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { agent_minutes: 4, cost_usd: 0.7, cost_complete: false });
});

test("when no run was kept, the record's cost is incomplete", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { agent_minutes: 0, cost_usd: 0, cost_complete: false });
});

test("when another ticket finished while this one ran, all of this one's runs count", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 7, pr: 8, at: "2026-12-02T00:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { ticket: 7 });

  given.another_merged_pr(scenario, { ticket: 10, pr: 11, at: "2026-12-03T00:00:00Z" });
  given.a_kept_run(scenario, "explore", { dollars: 1, at: "2026-12-01T00:00:00Z" });
  given.a_kept_run(scenario, "implement", { dollars: 2, at: "2026-12-02T12:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { ticket: 10, cost_usd: 3 });
});

test("when a ticket needed a second PR, each record counts only its own runs", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_pr_closed_unmerged(t, { ticket: 7, pr: 8, at: "2026-12-02T00:00:00Z" });
  given.a_kept_run(scenario, "explore", { dollars: 8, at: "2026-11-30T00:00:00Z" });
  given.a_kept_run(scenario, "implement", { dollars: 1, at: "2026-12-01T00:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 8, cost_usd: 9 });

  given.another_merged_pr(scenario, { ticket: 7, pr: 9, at: "2026-12-04T00:00:00Z" });
  given.a_kept_run(scenario, "implement", { dollars: 2, at: "2026-12-03T00:00:00Z" });
  given.a_kept_run(scenario, "retro", { dollars: 4, at: "2026-12-04T00:01:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 9, cost_usd: 6 });

  await when.the_ticket_is_recorded(scenario, { pr: 8 });
  then.the_record_said(scenario, { pr: 8, cost_usd: 9 });
});
