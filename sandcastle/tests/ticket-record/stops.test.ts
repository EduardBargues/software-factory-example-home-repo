import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when explore needed a human twice before an easy call, the record has two stops", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { ending: "needs-a-human" });
  given.a_kept_run(scenario, "explore", { ending: "needs-a-human" });
  given.a_kept_run(scenario, "explore", { ending: "easy-call" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 2 });
});

test("when a review required changes, the record has one stop", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "review", { ending: "changes-required" });
  given.a_kept_run(scenario, "review", { ending: "fixed" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 1 });
});

test("when both explore and review stopped, the record adds them up", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { ending: "needs-a-human" });
  given.a_kept_run(scenario, "review", { ending: "changes-required" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 2 });
});

test("when tasks stopped, the record counts the stops of each", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { ending: "needs-a-human" });
  given.a_kept_run(scenario, "explore", { ending: "needs-a-human" });
  given.a_kept_run(scenario, "review", { ending: "changes-required" });
  await when.the_ticket_is_recorded(scenario);
  then.the_tasks_stopped(scenario, { explore: 2, implement: 0, review: 1, retro: 0 });
});

test("when a ticket went straight through, the record has no stops", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { ending: "easy-call" });
  given.a_kept_run(scenario, "review", { ending: "fixed" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 0 });
});

test("when runs failed, they are not stops", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "explore", { ending: "failure" });
  given.a_kept_run(scenario, "review", { ending: "failure" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 0 });
});

test("when a ticket needed a second PR, each record counts only its own stops", async (t) => {
  const scenario = given.a_pr_closed_unmerged(t, { ticket: 7, pr: 8, at: "2026-12-02T00:00:00Z" });
  given.a_kept_run(scenario, "explore", { ending: "needs-a-human", at: "2026-12-01T00:00:00Z" });
  given.a_kept_run(scenario, "review", { ending: "changes-required", at: "2026-12-01T12:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 8, stops: 2 });

  given.another_merged_pr(scenario, { ticket: 7, pr: 9, at: "2026-12-04T00:00:00Z" });
  given.a_kept_run(scenario, "explore", { ending: "needs-a-human", at: "2026-12-03T00:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 9, stops: 1 });
});

test("when an earlier PR was closed unmerged, the ticket's wait is an implement stop", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.an_earlier_pr(scenario, { pr: 8, merged: false, at: "2026-12-27T10:00:00Z" });
  given.a_kept_run(scenario, "implement", { ending: "pr-opened", at: "2026-12-27T11:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 1 });
  then.the_tasks_stopped(scenario, { explore: 0, implement: 1, review: 0, retro: 0 });
});

test("when an earlier PR merged, it is not a stop", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.an_earlier_pr(scenario, { pr: 8, merged: true, at: "2026-12-27T10:00:00Z" });
  given.a_kept_run(scenario, "implement", { ending: "pr-opened", at: "2026-12-27T11:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 0 });
});

test("when the recorded PR itself was closed unmerged, its closing is not a stop", async (t) => {
  const scenario = given.a_pr_closed_unmerged(t);
  given.a_kept_run(scenario, "implement", { ending: "pr-opened" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { stops: 0 });
});

test("when a PR was closed unmerged before the ticket's last record, this record leaves it out", async (t) => {
  const scenario = given.a_pr_closed_unmerged(t, { ticket: 7, pr: 8, at: "2026-12-02T00:00:00Z" });
  given.an_earlier_pr(scenario, { pr: 6, merged: false, at: "2026-12-01T00:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 8, stops: 1 });

  given.another_merged_pr(scenario, { ticket: 7, pr: 9, at: "2026-12-04T00:00:00Z" });
  given.a_kept_run(scenario, "implement", { ending: "pr-opened", at: "2026-12-03T00:00:00Z" });
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { pr: 9, stops: 0 });
});
