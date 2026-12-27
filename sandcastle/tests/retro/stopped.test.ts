import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const RETRO_TICKET = "https://github.com/acme/shop/issues/100";
const FIRST_SUB_ISSUE = "https://github.com/acme/shop/issues/101";
const SEEN_BEFORE = "https://github.com/acme/shop/issues/50";
const REFUSED = "403 Resource not accessible by personal access token";
const TIMED_OUT = "504 Gateway Timeout";

test("when a sub-issue can't be filed, retro stops and names what it already posted", async (t) => {
  const scenario = given.a_report_to_file(t, "Three catches.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, { title: "Skill names the seam" });
  given.a_proposal(scenario, { title: "Prompt names the ticket" });
  given.github_refuses_request(scenario, { after: 4 });
  await when.the_report_is_filed(scenario);
  then.filing_stopped(scenario, {
    posted: [RETRO_TICKET, FIRST_SUB_ISSUE],
    maybePosted: null,
    reason: `can't file "Skill names the seam": ${REFUSED}`,
  });
  then.github_was_written_in_order(scenario, [
    "created acme/shop#100",
    "created acme/shop#101",
    "linked acme/shop#101",
  ]);
});

test("when GitHub times out while a sub-issue is created, retro says it may have been created", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.github_times_out_on_request(scenario, { after: 2 });
  await when.the_report_is_filed(scenario);
  then.filing_stopped(scenario, {
    posted: [RETRO_TICKET],
    maybePosted: "Lint bans bare except",
    reason: `can't file "Lint bans bare except": ${TIMED_OUT}`,
  });
  then.github_was_sent_the_create(scenario, { times: 2 });
  then.github_was_written_in_order(scenario, ["created acme/shop#100"]);
});

test("when GitHub times out while the retro ticket is created, retro says it may have been created", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.github_times_out_on_request(scenario, { after: 1 });
  await when.the_report_is_filed(scenario);
  then.it_may_have_been_filed(scenario, 'Retro: #7 "Poll skips closed issues"', TIMED_OUT);
  then.the_run_ended_with(scenario, {
    outcome: "failure",
    detail: `filing failed: ${TIMED_OUT}; may have been created: Retro: #7 "Poll skips closed issues"`,
    posted: false,
  });
  then.github_was_sent_the_create(scenario, { times: 1 });
});

test("when a comment fails, retro names what it already posted", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.an_open_sub_issue(scenario, { repo: "acme/shop", number: 50, title: "Lint bans except" });
  given.a_proposal(scenario, { title: "Lint bans except" });
  given.github_refuses_request(scenario, { after: 2 });
  await when.the_report_is_filed(scenario);
  then.filing_stopped(scenario, {
    posted: [RETRO_TICKET],
    maybePosted: null,
    reason: `can't comment on ${SEEN_BEFORE}: ${REFUSED}`,
  });
  then.the_run_ended_with(scenario, {
    outcome: "failure",
    detail: `filing stopped part-way through ${RETRO_TICKET}: can't comment on ${SEEN_BEFORE}: ${REFUSED}; already posted: ${RETRO_TICKET}`,
    posted: true,
  });
});

test("when GitHub times out on a comment, retro says it may have been created", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.an_open_sub_issue(scenario, { repo: "acme/shop", number: 50, title: "Lint bans except" });
  given.a_proposal(scenario, { title: "Lint bans except" });
  given.github_times_out_on_request(scenario, { after: 2 });
  await when.the_report_is_filed(scenario);
  then.filing_stopped(scenario, {
    posted: [RETRO_TICKET],
    maybePosted: `a comment on ${SEEN_BEFORE}`,
    reason: `can't comment on ${SEEN_BEFORE}: ${TIMED_OUT}`,
  });
});

test("when a link fails, retro names what it already posted, the unlinked sub-issue included", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.github_refuses_request(scenario, { after: 3 });
  await when.the_report_is_filed(scenario);
  then.filing_stopped(scenario, {
    posted: [RETRO_TICKET, FIRST_SUB_ISSUE],
    maybePosted: null,
    reason: `can't link ${FIRST_SUB_ISSUE}: ${REFUSED}`,
  });
});

test("when the ranked list fails, retro names what it already posted, comments included", async (t) => {
  const scenario = given.a_report_to_file(t, "Two catches.");
  given.an_open_sub_issue(scenario, { repo: "acme/shop", number: 50, title: "Lint bans except" });
  given.a_proposal(scenario, { title: "Lint bans except" });
  given.a_proposal(scenario, { title: "Skill names the seam" });
  given.github_refuses_request(scenario, { after: 5 });
  await when.the_report_is_filed(scenario);
  then.filing_stopped(scenario, {
    posted: [RETRO_TICKET, `a comment on ${SEEN_BEFORE}`, FIRST_SUB_ISSUE],
    maybePosted: null,
    reason: `can't list the proposals in ${RETRO_TICKET}: ${REFUSED}`,
  });
});

test("when filing stops part-way, the run summary says it was posted and links the retro ticket", async (t) => {
  const scenario = given.a_report_to_file(t, "Two catches.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, { title: "Skill names the seam" });
  given.github_times_out_on_request(scenario, { after: 4 });
  await when.the_report_is_filed(scenario);
  then.the_run_ended_with(scenario, {
    outcome: "failure",
    detail: `filing stopped part-way through ${RETRO_TICKET}: can't file "Skill names the seam": ${TIMED_OUT}; it may have been created; already posted: ${RETRO_TICKET}, ${FIRST_SUB_ISSUE}`,
    posted: true,
  });
});

test("when nothing could be filed, the run summary says nothing was posted", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.github_refuses_request(scenario, { after: 1 });
  await when.the_report_is_filed(scenario);
  then.the_run_ended_with(scenario, {
    outcome: "failure",
    detail: `filing failed: ${REFUSED}`,
    posted: false,
  });
});

test("when the whole report is filed, the run summary links the retro ticket", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  await when.the_report_is_filed(scenario);
  then.the_run_ended_with(scenario, {
    outcome: "report",
    detail: `filed ${RETRO_TICKET} with 1 sub-issues, 0 seen before`,
    posted: true,
  });
});

test("when GitHub times out with an HTML page, the reason leaves the page out", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.github_times_out_with_a_page(scenario, { after: 2 });
  await when.the_report_is_filed(scenario);
  then.filing_stopped(scenario, {
    posted: [RETRO_TICKET],
    maybePosted: "Lint bans bare except",
    reason: `can't file "Lint bans bare except": 504 with an HTML page`,
  });
});

test("when the ticket's title holds HTML, the run summary gets it as plain text", async (t) => {
  const scenario = given.a_report_to_file(t, "Clean cycle.");
  given.the_ticket_is_titled(scenario, "Support <details>");
  given.github_times_out_on_request(scenario, { after: 0 });
  await when.the_report_is_filed(scenario);
  then.the_run_ended_with(scenario, {
    outcome: "failure",
    detail: `filing failed: ${TIMED_OUT}; may have been created: Retro: #7 "Support details"`,
    posted: false,
  });
});
