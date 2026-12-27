import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when the ticket is a throwaway, it leaves no record", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_ticket_is_titled(scenario, "Throwaway: check the review label");
  await when.the_ticket_is_recorded(scenario);
  then.it_was_skipped(scenario);
  then.there_are_no_records(scenario);
});

test("when the ticket is a scratch one, it leaves no record", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_ticket_is_titled(scenario, "scratch/403 one");
  await when.the_ticket_is_recorded(scenario);
  then.it_was_skipped(scenario);
  then.there_are_no_records(scenario);
});

test("when a title only mentions a throwaway, the ticket is recorded", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_ticket_is_titled(scenario, "Delete throwaway branches");
  await when.the_ticket_is_recorded(scenario);
  then.the_record_said(scenario, { outcome: "merged" });
});

test("when the PR is still open, it is refused", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_open_pr(t);
  await when.the_ticket_is_recorded(scenario);
  then.it_was_refused(scenario, "pr-open");
  then.there_are_no_records(scenario);
});

test("when the PR doesn't exist, it is refused", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t, { pr: 193 });
  await when.the_ticket_is_recorded(scenario, { pr: 999 });
  then.it_was_refused(scenario, "pr-not-found");
});

test("when the PR's branch names no ticket, it is refused", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_prs_branch_is(scenario, "fix-typo");
  await when.the_ticket_is_recorded(scenario);
  then.it_was_refused(scenario, "no-ticket");
});

test("when the PR's ticket doesn't exist, it is refused", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.the_ticket_was_deleted(scenario);
  await when.the_ticket_is_recorded(scenario);
  then.it_was_refused(scenario, "no-ticket");
});

test("when GitHub fails, there is no record and the reason is given", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.github_is_down(scenario);
  await when.the_ticket_is_recorded(scenario);
  then.github_failed(scenario, "503 Service Unavailable");
  then.there_are_no_records(scenario);
});

test("when a kept run can't be downloaded, there is no record", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_run_that_cannot_be_downloaded(scenario, "review");
  await when.the_ticket_is_recorded(scenario);
  then.a_run_was_unreadable(scenario, "review", /no artifact matches/);
  then.there_are_no_records(scenario);
});

test("when a kept run's summary has another shape, there is no record", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_run_whose_summary_is(scenario, "review", '{"task":"review"}');
  await when.the_ticket_is_recorded(scenario);
  then.a_run_was_unreadable(scenario, "review", /duration_ms/);
  then.there_are_no_records(scenario);
});
