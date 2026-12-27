import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when GitHub refuses the push", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  given.github_will_refuse_the_push(scenario, "403 Resource not accessible");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, {
    reason: "github-failed",
    error: "403 Resource not accessible",
    published: [],
  });
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "nothing was published");
  then.the_pr_is(scenario, "draft");
});

test("when GitHub refuses the comment", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  given.github_will_refuse_the_comment(scenario, "403 Resource not accessible");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, {
    reason: "github-failed",
    error: "403 Resource not accessible",
    published: ["fixes"],
  });
  then.the_fix_was_pushed(scenario);
  then.the_pr_got_no_comment(scenario);
  then.the_pr_is(scenario, "draft");
});

test("when GitHub refuses the label", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_left(scenario, "blocking", "poll.py has no test");
  given.github_will_refuse_the_label(scenario, "403 Resource not accessible");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, {
    reason: "github-failed",
    error: "403 Resource not accessible",
    published: ["comment"],
  });
  then.the_pr_got_comments_with(scenario, "**Verdict: changes-required**", "the review is posted");
  then.the_pr_carries_only(scenario, "agent:review");
});

test("when GitHub refuses the draft state", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_pr_will_be_ready(scenario);
  given.the_agent_left(scenario, "blocking", "poll.py has no test");
  given.github_will_refuse_the_draft_state(scenario, "403 Resource not accessible");
  await when.the_review_is_published(scenario);
  then.publishing_failed(scenario, {
    reason: "github-failed",
    error: "403 Resource not accessible",
    published: ["comment", "label"],
  });
  then.the_pr_got_comments_with(scenario, "**Verdict: changes-required**", "the review is posted");
  then.the_pr_carries_only(scenario, "agent:review", "review:changes-required");
  then.the_pr_is(scenario, "ready");
});
