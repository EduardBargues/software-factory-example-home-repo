import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when the repo is not supported", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_be_in_the_repo(scenario, "acme/unknown");
  await when.the_review_is_prepared(scenario);
  then.it_was_refused(scenario, {
    reason: "unsupported-repo",
    supported: ["acme/shop", "acme/docs"],
  });
});

test("when the PR does not exist", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_not_exist(scenario);
  await when.the_review_is_prepared(scenario);
  then.it_was_refused(scenario, { reason: "pr-not-found" });
});

test("when the PR is closed", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_be_closed(scenario);
  await when.the_review_is_prepared(scenario);
  then.it_was_refused(scenario, { reason: "pr-closed" });
});

test("when the PR is merged", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_be_merged(scenario);
  await when.the_review_is_prepared(scenario);
  then.it_was_refused(scenario, { reason: "pr-closed" });
});

test("when the PR comes from a fork", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_come_from_a_fork(scenario);
  await when.the_review_is_prepared(scenario);
  then.it_was_refused(scenario, { reason: "pr-from-fork" });
});

test("when the cloud reviews a PR the local factory owns", {
  expectFailure: /not implemented/,
}, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_carry(scenario, "sf:local");
  await when.the_review_is_prepared(scenario);
  then.it_was_refused(scenario, { reason: "owned-by-local-factory" });
});

test("when GitHub fails", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.github_will_fail(scenario, "503 Service Unavailable");
  await when.the_review_is_prepared(scenario);
  then.preparing_failed(scenario, { reason: "github-failed", error: "503 Service Unavailable" });
});

test("when GitHub fails to look up the ticket", { expectFailure: /not implemented/ }, async (t) => {
  const scenario = given.an_open_pr_will_be_reviewed(t);
  given.the_pr_will_link_the_ticket(scenario, "Poll each repo once");
  given.github_will_fail_to_look_up_the_ticket(scenario, "503 Service Unavailable");
  await when.the_review_is_prepared(scenario);
  then.preparing_failed(scenario, { reason: "github-failed", error: "503 Service Unavailable" });
});
