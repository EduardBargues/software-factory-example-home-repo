import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when the agent fails", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_failed(scenario, "usage limit reached");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, { reason: "claude-failed", error: "usage limit reached" });
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "the agent failed");
  then.the_failure_note_links_the_run(scenario);
  then.the_pr_is(scenario, "draft");
});

test("when the agent leaves uncommitted changes", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_left_uncommitted_changes(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, { reason: "uncommitted-changes" });
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "uncommitted changes");
  then.the_failure_note_links_the_run(scenario);
  then.the_pr_is(scenario, "draft");
});

test("when the agent changes a protected path", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "ruff.toml");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, {
    reason: "protected-changes",
    paths: ["ruff.toml"],
    settings: [],
  });
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "protected paths: `ruff.toml`");
  then.the_failure_note_links_the_run(scenario);
  then.the_pr_is(scenario, "draft");
});

test("when the agent changes a brake setting", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_changed_the_brake_setting(scenario, "tool.coverage.report.fail_under");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, {
    reason: "protected-changes",
    paths: [],
    settings: ["tool.coverage.report.fail_under"],
  });
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "`tool.coverage.report.fail_under`");
  then.the_failure_note_links_the_run(scenario);
  then.the_pr_is(scenario, "draft");
});

test("when someone pushes during the review", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  given.someone_pushed_during_the_review(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, { reason: "branch-moved" });
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "new commits");
  then.the_failure_note_links_the_run(scenario);
  then.the_pr_is(scenario, "draft");
});

test("when someone pushes while the agent finds nothing to fix", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.someone_pushed_during_the_review(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, { reason: "branch-moved" });
  then.the_pr_got_comments_with(scenario, "new commits");
  then.the_pr_is(scenario, "draft");
});

test("when the PR is closed during the review", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  given.the_pr_was_closed_during_the_review(scenario);
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, { reason: "pr-closed" });
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_no_comment(scenario);
});

test("when a dry run fails", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.it_will_be_a_dry_run(scenario);
  given.the_agent_failed(scenario, "usage limit reached");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, { reason: "claude-failed", error: "usage limit reached" });
  then.the_pr_got_no_comment(scenario);
});
