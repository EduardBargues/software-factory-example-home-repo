import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when nothing needs fixing", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  await when.the_review_is_published(scenario);
  then.it_was_published(scenario, "good-as-is");
  then.the_pr_got_comments_with(scenario, "**Verdict: good-as-is**");
  then.the_pr_is(scenario, "ready");
  then.the_pr_carries_only(scenario, "agent:review");
});

test("when the agent committed fixes", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  await when.the_review_is_published(scenario);
  then.it_was_published(scenario, "fixed");
  then.the_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "**Verdict: fixed**");
  then.the_pr_is(scenario, "ready");
});

test("when a judgment call is left for a human", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_left(scenario, "judgment", "Is one poll per minute enough?");
  await when.the_review_is_published(scenario);
  then.it_was_published(scenario, "good-as-is");
  then.the_pr_got_comments_with(scenario, "**judgment** Is one poll per minute enough?");
  then.the_pr_is(scenario, "ready");
});

test("when a blocking finding is left", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  given.the_agent_left(scenario, "blocking", "poll.py has no test");
  await when.the_review_is_published(scenario);
  then.it_was_published(scenario, "changes-required");
  then.the_fix_was_pushed(scenario);
  then.the_pr_got_comments_with(scenario, "**blocking** poll.py has no test");
  then.the_pr_carries_only(scenario, "agent:review", "review:changes-required");
  then.the_pr_is(scenario, "draft");
});

test("when an acceptance criterion is not met", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_agent_found_unmet(scenario, "Each repo is polled once");
  await when.the_review_is_published(scenario);
  then.it_was_published(scenario, "changes-required");
  then.the_pr_got_comments_with(scenario, "❌ Each repo is polled once");
  then.the_pr_carries_only(scenario, "agent:review", "review:changes-required");
  then.the_pr_is(scenario, "draft");
});

test("when a ready PR needs changes", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_pr_will_be_ready(scenario);
  given.the_agent_left(scenario, "blocking", "poll.py has no test");
  await when.the_review_is_published(scenario);
  then.it_was_published(scenario, "changes-required");
  then.the_pr_carries_only(scenario, "agent:review", "review:changes-required");
  then.the_pr_is(scenario, "draft");
});

test("when a PR that needed changes passes", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.the_pr_will_carry(scenario, "review:changes-required");
  await when.the_review_is_published(scenario);
  then.it_was_published(scenario, "good-as-is");
  then.the_pr_carries_only(scenario, "agent:review");
  then.the_pr_is(scenario, "ready");
});

test("when it is a dry run", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_agent_reviewed_a_draft_pr(t);
  given.it_will_be_a_dry_run(scenario);
  given.the_agent_committed_a_fix_to(scenario, "src/app/poll.py");
  await when.the_review_is_published(scenario);
  then.it_was_previewed_with_its_comment(scenario, "fixed");
  then.no_fix_was_pushed(scenario);
  then.the_pr_got_no_comment(scenario);
  then.the_pr_is(scenario, "draft");
});
