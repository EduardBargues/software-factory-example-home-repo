import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when a run failed and kept nothing, it counts", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_failed_run(scenario, "implement");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("when a run timed out and kept nothing, it counts", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_timed_out_run(scenario, "review");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("when GitHub itself calls a run timed out, it counts", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_run_github_calls_timed_out(scenario, "implement");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("when a failed run was also kept, it counts once", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_failed_run(scenario, "explore", { kept: true });
  given.a_timed_out_run(scenario, "review", { kept: true });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 2 });
});

test("when only the kept run says it failed, it counts", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "review", { ending: "failure" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("when runs ended before their agent started, they don't count", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_skipped_run(scenario, "explore");
  given.a_run_cancelled_in_the_queue(scenario, "explore");
  given.a_run_cancelled_during_setup(scenario, "implement");
  given.a_run_cancelled_before_its_first_step(scenario, "review");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 0 });
});

test("when a ticket went straight through, it has no failed runs", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_run_that_passed(scenario, "explore");
  given.a_run_that_passed(scenario, "implement");
  given.a_run_that_passed(scenario, "review");
  given.a_run_that_passed(scenario, "retro");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 0 });
});

test("when several tasks failed, the record splits the failures by task", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_failed_run(scenario, "explore");
  given.a_failed_run(scenario, "implement");
  given.a_timed_out_run(scenario, "implement");
  given.a_run_that_passed(scenario, "review");
  await when.the_ticket_is_recorded(scenario);
  then.the_tasks_failed(scenario, { explore: 1, implement: 2, review: 0, retro: 0 });
});

test("when the retro has just failed and its workflow is still running, it counts", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_retro_has_just_failed(scenario);
  await when.the_ticket_is_recorded(scenario);
  then.the_tasks_failed(scenario, { explore: 0, implement: 0, review: 0, retro: 1 });
});

test("when a failed run passed on its second attempt, the first one counts", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_run_that_passed_on_its_second_attempt(scenario, "review");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("when a run failed on both of its attempts, it counts twice", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_run_that_failed_on_both_attempts(scenario, "review");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 2 });
});

test("when other tickets have failed runs, they don't count", async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 18, pr: 19 });
  given.a_failed_run(scenario, "implement");
  given.a_failed_run(scenario, "implement", { of: 184 });
  given.a_failed_run(scenario, "explore", { of: 19 });
  given.a_failed_run(scenario, "review", { of: 18 });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("when many runs came after a failed one, it still counts", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_failed_run(scenario, "explore");
  given.many_skipped_runs(scenario, "explore", 150);
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("when a ticket needed a second PR, each record counts only its own failed runs", async (t) => {
  const scenario = given.a_pr_closed_unmerged(t, { ticket: 7, pr: 8, at: "2026-12-02T00:00:00Z" });
  given.a_failed_run(scenario, "explore", { at: "2026-11-30T00:00:00Z" });
  given.a_failed_run(scenario, "implement", { at: "2026-12-01T00:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 8, failed_runs: 2 });

  given.another_merged_pr(scenario, { ticket: 7, pr: 9, at: "2026-12-04T00:00:00Z" });
  given.a_failed_run(scenario, "implement", { at: "2026-12-03T00:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 9, failed_runs: 1 });

  await when.the_ticket_is_recorded(scenario, { pr: 8 });
  then.the_record_said(scenario, { pr: 8, failed_runs: 2 });
});

test("when a run failed and kept nothing, it counts as one of its task's runs", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_failed_run(scenario, "implement");
  given.a_kept_run(scenario, "implement", {});
  given.a_failed_run(scenario, "review", { kept: true });
  await when.the_ticket_is_recorded(scenario);
  then.the_tasks_ran(scenario, { explore: 0, implement: 2, review: 1, retro: 0 });
});

test("when a run failed before the ticket was opened, it doesn't count", async (t) => {
  const scenario = given.a_merged_pr(t, { opened: "2026-12-27T10:30:00Z" });
  given.a_failed_run(scenario, "review", { at: "2026-12-27T10:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 0 });
});

test("when a run failed in the second the ticket was opened, it counts", async (t) => {
  const scenario = given.a_merged_pr(t, { opened: "2026-12-27T10:00:00Z" });
  given.a_failed_run(scenario, "explore", { at: "2026-12-27T10:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
});

test("the record stops reading runs at the first one from before the ticket", async (t) => {
  const scenario = given.a_merged_pr(t, { opened: "2026-12-27T10:30:00Z" });
  given.many_skipped_runs(scenario, "explore", 250, "2026-12-27T10:00:00Z");
  given.a_failed_run(scenario, "explore", { at: "2026-12-27T11:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { failed_runs: 1 });
  then.the_runs_were_read_in_pages(scenario, "explore", 1);
});
