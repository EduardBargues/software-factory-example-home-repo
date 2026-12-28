import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const HOME_REPO = "EduardBargues/software-factory-example-home-repo";
const RETRO_QUOTED = "Shorten titles like Retro: #7";

test("when a proposal matches an open retro sub-issue, its evidence is commented there and the retro ticket marks it as seen before", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.an_open_sub_issue(scenario, {
    repo: "acme/shop",
    number: 50,
    title: "Lint  bans BARE except",
  });
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [], { recurred: [{ repo: "acme/shop", number: 50 }] });
  then.the_sub_issue_was_commented(
    scenario,
    50,
    [
      'Seen again in the retro of acme/shop#7 "Poll skips closed issues", PR acme/shop#9 "Skip closed issues", listed in https://github.com/acme/shop/issues/100.',
      "",
      "- **Evidence:**",
      "  - review run 123: fixed src/app/poll.py:14, a bare except",
    ].join("\n"),
  );
  then.the_retro_ticket_listed(scenario, [
    "### Worth building",
    '1. acme/shop#50 "Lint bans BARE except" — impact medium · effort S · seen before',
  ]);
});

test("when a proposal that isn't worth building was seen before, its evidence is still commented", async (t) => {
  const scenario = given.a_report_to_file(t, "One small catch, again.");
  given.an_open_sub_issue(scenario, { repo: "acme/shop", number: 50, title: RETRO_QUOTED });
  given.a_priced_proposal(scenario, RETRO_QUOTED, {
    impact: "low",
    effort: "S",
    worth: false,
  });
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [], { recurred: [{ repo: "acme/shop", number: 50 }] });
  then.github_was_written_in_order(scenario, [
    "created acme/shop#100",
    "commented on acme/shop#50",
    "rewrote acme/shop#100",
  ]);
  then.the_retro_ticket_listed(scenario, [
    "### Worth building",
    "None worth building.",
    "### Not worth building",
    `1. acme/shop#50 "${RETRO_QUOTED}" — impact low · effort S · seen before`,
  ]);
});

test("when only a retro ticket, a closed sub-issue or another repo's issue matches, a new sub-issue is filed", async (t) => {
  const scenario = given.a_report_to_file(t, "Five catches.");
  const retroTicketTitle = 'Retro: #3 "Poll retries"';
  given.an_open_retro_ticket(scenario, { repo: "acme/shop", number: 50, title: retroTicketTitle });
  given.a_closed_sub_issue(scenario, { repo: "acme/shop", number: 51, title: "Closed before" });
  given.an_open_sub_issue(scenario, { repo: HOME_REPO, number: 52, title: "Open elsewhere" });
  given.an_open_issue_retro_did_not_file(scenario, {
    repo: "acme/shop",
    number: 53,
    title: "Filed by hand",
  });
  given.a_proposal(scenario, { title: retroTicketTitle });
  given.a_proposal(scenario, { title: "Closed before" });
  given.a_proposal(scenario, { title: "Open elsewhere" });
  given.a_proposal(scenario, { title: "Filed by hand" });
  given.a_proposal(scenario, { title: "Skill names the seam", repo: HOME_REPO });
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [
    { repo: "acme/shop", number: 101 },
    { repo: "acme/shop", number: 102 },
    { repo: "acme/shop", number: 103 },
    { repo: "acme/shop", number: 104 },
    { repo: HOME_REPO, number: 105 },
  ]);
  then.nothing_was_commented(scenario);
});

test("when the open sub-issues can't be read, nothing is filed", async (t) => {
  const scenario = given.a_report_to_file(t, "Two catches.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, { title: "Skill names the seam", repo: HOME_REPO });
  given.github_refuses_to_list_the_second_repo(scenario);
  await when.the_report_is_filed(scenario);
  then.nothing_was_filed(scenario, "403 Resource not accessible by personal access token");
});

test("when a proposal matches the last of more than a hundred open sub-issues, it is still seen before", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.open_sub_issues(scenario, { count: 101 });
  given.a_proposal(scenario, { title: "Catch 101" });
  await when.the_report_is_filed(scenario);
  then.only_these_recurred(scenario, [{ repo: "acme/shop", number: 101 }]);
});

test("when only a pull request matches, a new sub-issue is filed", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.an_open_pull_request(scenario, {
    repo: "acme/shop",
    number: 50,
    title: "Lint bans bare except",
  });
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [{ repo: "acme/shop", number: 101 }]);
  then.nothing_was_commented(scenario);
});

test("when GitHub times out on the open sub-issues, they are read again", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.an_open_sub_issue(scenario, {
    repo: "acme/shop",
    number: 50,
    title: "Lint bans bare except",
  });
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.github_times_out_on_the_list(scenario);
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [], { recurred: [{ repo: "acme/shop", number: 50 }] });
});

test("when GitHub's list of open sub-issues is cut off once, it is read again and the match is seen before", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.an_open_sub_issue(scenario, {
    repo: "acme/shop",
    number: 50,
    title: "Lint bans bare except",
  });
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.githubs_answer_is_cut_off(scenario);
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [], { recurred: [{ repo: "acme/shop", number: 50 }] });
});

test("when the second page of open sub-issues is cut off, the list is read again and the match is seen before", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.open_sub_issues(scenario, { count: 101 });
  given.a_proposal(scenario, { title: "Catch 101" });
  given.githubs_second_answer_is_cut_off(scenario);
  await when.the_report_is_filed(scenario);
  then.only_these_recurred(scenario, [{ repo: "acme/shop", number: 101 }]);
});

test("when GitHub's list of open sub-issues is cut off every time, nothing is filed and the reason is given", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.githubs_every_answer_is_cut_off(scenario);
  await when.the_report_is_filed(scenario);
  then.nothing_was_filed(scenario, "GitHub's answer is unreadable");
});

test("when GitHub fails before it receives the comment, it is sent again", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch, again.");
  given.an_open_sub_issue(scenario, {
    repo: "acme/shop",
    number: 50,
    title: "Lint bans bare except",
  });
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.github_is_unreachable_for_the_comment(scenario);
  await when.the_report_is_filed(scenario);
  then.github_was_written_in_order(scenario, [
    "created acme/shop#100",
    "commented on acme/shop#50",
    "rewrote acme/shop#100",
  ]);
});
