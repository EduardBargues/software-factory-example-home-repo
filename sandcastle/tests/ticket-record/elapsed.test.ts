import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const CYCLE = { opened: "2026-12-27T08:00:00Z", at: "2026-12-27T12:00:00Z" };

test("when a ticket stopped once, its record splits the time from asking to merged", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "review", { minutes: 5, at: "2026-12-27T10:27:00Z" });
  given.a_kept_run(scenario, "implement", { minutes: 20, at: "2026-12-27T10:05:00Z" });
  given.a_kept_run(scenario, "explore", {
    minutes: 10,
    at: "2026-12-27T09:00:00Z",
    ending: "needs-a-human",
  });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, {
    before_start: 60,
    working: 35,
    waiting_for_human: 55 + 88,
    between_runs: 2,
  });
});

test("when the retro runs after the merge, it adds no time", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "review", { minutes: 60, at: "2026-12-27T10:00:00Z" });
  given.a_kept_run(scenario, "retro", { minutes: 30, at: "2026-12-27T12:01:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, {
    before_start: 120,
    working: 60,
    waiting_for_human: 60,
    between_runs: 0,
  });
});

test("when runs overlap, the shared time counts once", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "review", { minutes: 60, at: "2026-12-27T08:00:00Z" });
  given.a_kept_run(scenario, "review", { minutes: 60, at: "2026-12-27T08:30:00Z" });
  given.a_kept_run(scenario, "review", { minutes: 6, at: "2026-12-27T08:40:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, {
    before_start: 0,
    working: 90,
    waiting_for_human: 150,
    between_runs: 0,
  });
});

test("when the PR merges during a review, only the time until the merge counts", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "review", { minutes: 60, at: "2026-12-27T11:30:00Z" });
  given.a_kept_run(scenario, "review", { minutes: 60, at: "2026-12-27T13:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, {
    before_start: 210,
    working: 30,
    waiting_for_human: 0,
    between_runs: 0,
  });
});

test("when a ticket needed a second PR, its time starts when the first one closed", async (t) => {
  const scenario = given.a_pr_closed_unmerged(t, { ...CYCLE, ticket: 7, pr: 8 });
  await when.the_ticket_is_recorded(scenario);
  given.another_merged_pr(scenario, { ...CYCLE, ticket: 7, pr: 9, at: "2026-12-27T15:00:00Z" });
  given.a_kept_run(scenario, "implement", { minutes: 60, at: "2026-12-27T13:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, {
    before_start: 60,
    working: 60,
    waiting_for_human: 60,
    between_runs: 0,
  });
});

test("when only the retro was kept, the time is blank", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "retro", { at: "2026-12-27T12:01:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, null);
});

test("when a run's artifact has expired, the time is blank", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.an_expired_run(scenario, "explore");
  given.a_kept_run(scenario, "review", { at: "2026-12-27T10:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, null);
});

test("when explore ran again after implement, the time follows the order of the runs", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "explore", { minutes: 10, at: "2026-12-27T11:00:00Z" });
  given.a_kept_run(scenario, "implement", { minutes: 10, at: "2026-12-27T08:30:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, {
    before_start: 30,
    working: 20,
    waiting_for_human: 50,
    between_runs: 140,
  });
});

test("when an earlier PR was closed unmerged, the time until the next run waits for a human", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "implement", { minutes: 10, at: "2026-12-27T08:00:00Z" });
  given.an_earlier_pr(scenario, { pr: 8, merged: false, at: "2026-12-27T09:00:00Z" });
  given.a_kept_run(scenario, "implement", { minutes: 10, at: "2026-12-27T10:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, {
    before_start: 0,
    working: 20,
    waiting_for_human: 60 + 110,
    between_runs: 50,
  });
});

test("when no run was kept, a closed earlier PR doesn't split the time", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.an_earlier_pr(scenario, { pr: 8, merged: false, at: "2026-12-27T09:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_time_was_spent(scenario, null);
});

test("a record keeps when each of its kept runs started and finished, in order", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "retro", { minutes: 30, at: "2026-12-27T12:01:00Z" });
  given.a_kept_run(scenario, "explore", { minutes: 10, at: "2026-12-27T09:00:00Z" });
  given.a_kept_run(scenario, "review", {
    minutes: 5,
    at: "2026-12-27T12:40:00Z",
    ending: "failure",
  });
  given.a_kept_run(scenario, "implement", { minutes: 20, at: "2026-12-27T10:05:00Z" });
  given.a_failed_run(scenario, "implement", { at: "2026-12-27T10:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_runs_spanned(scenario, [
    { started_at: "2026-12-27T09:00:00.000Z", finished_at: "2026-12-27T09:10:00.000Z" },
    { started_at: "2026-12-27T10:05:00.000Z", finished_at: "2026-12-27T10:25:00.000Z" },
    { started_at: "2026-12-27T12:01:00.000Z", finished_at: "2026-12-27T12:31:00.000Z" },
    { started_at: "2026-12-27T12:40:00.000Z", finished_at: "2026-12-27T12:45:00.000Z" },
  ]);
});

test("when a run's artifact has expired, the record keeps no run times", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.a_kept_run(scenario, "review", { minutes: 5, at: "2026-12-27T10:00:00Z" });
  given.an_expired_run(scenario, "explore");
  await when.the_ticket_is_recorded(scenario);
  then.the_runs_spanned(scenario, null);
});

test("a closed earlier PR's stop is no run, so the record keeps no run time for it", async (t) => {
  const scenario = given.a_merged_pr(t, CYCLE);
  given.an_earlier_pr(scenario, { pr: 8, merged: false, at: "2026-12-27T09:30:00Z" });
  given.a_kept_run(scenario, "review", { minutes: 5, at: "2026-12-27T10:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_runs_spanned(scenario, [
    { started_at: "2026-12-27T10:00:00.000Z", finished_at: "2026-12-27T10:05:00.000Z" },
  ]);
});
