import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const TITLE = 'Retro: #7 "Poll skips closed issues"';

test("when a report has no proposals, only the retro ticket is filed, naming its origin", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 100);
  then.github_holds_only(scenario, TITLE);
  then.the_retro_ticket_said(
    scenario,
    "- **Problem:** Clean cycle.",
    '- **Origin:** the retro of acme/shop#7 "Poll skips closed issues", PR acme/shop#9 "Skip closed issues" (merged).',
    "No proposals: the cycle shows nothing to improve.",
    "- PR: https://github.com/acme/shop/pull/9 (merged)",
    "[run-review-9-1-2](https://github.com/acme/shop/actions/runs/1)",
    "`run-explore-7-3.json`",
    "implement: run 4 kept no artifact",
  );
});

test("when GitHub fails before it receives the create, it is sent again", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.github_is_unreachable(scenario, { sends: 3 });
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 100);
  then.github_was_sent_the_create(scenario, { times: 4 });
  then.github_holds_only(scenario, TITLE);
});

test("when GitHub stays unreachable, nothing is filed and the reason is given", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.github_is_unreachable(scenario, { sends: 4 });
  await when.the_report_is_filed(scenario);
  then.nothing_was_filed(scenario, "getaddrinfo ENOTFOUND api.github.com");
  then.github_was_sent_the_create(scenario, { times: 4 });
});

test("when GitHub times out on the create, it is not sent twice", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.github_times_out(scenario);
  await when.the_report_is_filed(scenario);
  then.it_may_have_been_filed(scenario, TITLE, "504 Gateway Timeout");
  then.github_was_sent_the_create(scenario, { times: 1 });
});

test("when the connection drops during the create, it is not sent twice", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.the_connection_drops(scenario);
  await when.the_report_is_filed(scenario);
  then.it_may_have_been_filed(scenario, TITLE, "other side closed");
  then.github_was_sent_the_create(scenario, { times: 1 });
});

test("when GitHub refuses the create, nothing is filed and the reason is given", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.github_refuses(scenario);
  await when.the_report_is_filed(scenario);
  then.nothing_was_filed(scenario, "403 Resource not accessible by personal access token");
  then.github_was_sent_the_create(scenario, { times: 1 });
});

test("when the token is replaced between filings, the next one still goes through", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 100);
  given.the_token_is_replaced(scenario);
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 101);
});

test("when connecting to GitHub times out, the create is sent again", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.connecting_to_github_times_out(scenario);
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 100);
  then.github_was_sent_the_create(scenario, { times: 2 });
});

test("when the network is lost after the create leaves, it is not sent twice", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.the_network_is_lost_after_the_create_leaves(scenario);
  await when.the_report_is_filed(scenario);
  then.it_may_have_been_filed(scenario, TITLE, "read EHOSTUNREACH");
  then.github_was_sent_the_create(scenario, { times: 1 });
});

test("when every GitHub address refuses the connection, the reason names the first", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.github_refuses_every_connection(scenario);
  await when.the_report_is_filed(scenario);
  then.nothing_was_filed(scenario, "connect ECONNREFUSED ::1:443");
});

test("when GitHub's answer to the create is cut off, it is not reported as filed", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.githubs_answer_is_cut_off(scenario);
  await when.the_report_is_filed(scenario);
  then.it_may_have_been_filed(scenario, TITLE, "GitHub's answer was cut off");
  then.github_was_sent_the_create(scenario, { times: 1 });
});

test("when the token is replaced before a create is sent again, the new one is used", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.the_token_is_replaced_before_the_next_send(scenario);
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 100);
});

test("when only the developer's gh login holds a token, the retro ticket is filed", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.only_gh_holds_the_token(scenario);
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 100);
});

test("when the PR names no ticket, the retro ticket is named after the PR", async (t) => {
  const scenario = given.a_report_without_proposals(t, "Clean cycle.");
  given.the_pr_names_no_ticket(scenario);
  await when.the_report_is_filed(scenario);
  then.github_holds_only(scenario, 'Retro: PR #9 "Skip closed issues"');
  then.the_retro_ticket_said(scenario, "- Ticket: none (the PR names no closing issue)");
});
