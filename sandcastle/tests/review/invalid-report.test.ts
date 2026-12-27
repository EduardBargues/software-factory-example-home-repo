import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when the agent does not answer with JSON", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_answered(scenario, "Looks good to me");
  await when.the_review_is_published(scenario);
  then.publishing_failed_for_an_invalid_report(scenario, "not valid JSON");
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "report is invalid");
  then.the_pr_is(scenario, "draft");
});

test("when the report lacks a field", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_report_left_out(scenario, "spec");
  await when.the_review_is_published(scenario);
  then.publishing_failed_for_an_invalid_report(scenario, "spec");
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "report is invalid");
  then.the_pr_is(scenario, "draft");
});

test("when the report leaves out a committed fix", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  given.the_report_did_not_list_the_fix(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed_for_an_invalid_report(
    scenario,
    "fixed: empty, but the agent committed fixes on the branch",
  );
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "report is invalid");
  then.the_pr_is(scenario, "draft");
});

test("when the report lists a fix nobody committed", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_report_listed_a_fix_nobody_committed(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed_for_an_invalid_report(
    scenario,
    "fixed: lists fixes, but the agent committed nothing",
  );
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "report is invalid");
  then.the_pr_is(scenario, "draft");
});

test("when the report lists a finding as fixed and left", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  given.the_report_listed_a_finding_as_fixed_and_left(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed_for_an_invalid_report(scenario, "list a finding once");
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "report is invalid");
  then.the_pr_is(scenario, "draft");
});

test("when the report names a file in the home folder", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_report_named_a_file_in_the_home_folder(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed_for_an_invalid_report(scenario, "local path");
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "report is invalid");
  then.the_pr_is(scenario, "draft");
});
