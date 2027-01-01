import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const FIELDS = [
  "title",
  "layer",
  "repo",
  "problem",
  "evidence",
  "change",
  "paths",
  "impact",
  "effort",
  "aspects",
  "worth_a_ticket",
];

test("when a report is valid, its proposals rank by worth, impact over effort, then impact", () => {
  const scenario = given.a_report("Six catches.");
  given.a_priced_proposal(scenario, "low-S", { impact: "low", effort: "S", worth: true });
  given.a_priced_proposal(scenario, "high-L", { impact: "high", effort: "L", worth: true });
  given.a_priced_proposal(scenario, "medium-S", { impact: "medium", effort: "S", worth: true });
  given.a_priced_proposal(scenario, "high-S", { impact: "high", effort: "S", worth: true });
  given.a_priced_proposal(scenario, "skip-high-S", { impact: "high", effort: "S", worth: false });
  given.a_priced_proposal(scenario, "medium-M", { impact: "medium", effort: "M", worth: true });
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Six catches.", [
    "high-S",
    "medium-S",
    "high-L",
    "medium-M",
    "low-S",
    "skip-high-S",
  ]);
});

test("when a report has no proposals, it is valid", () => {
  const scenario = given.a_report("Clean cycle.");
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Clean cycle.", []);
});

test("when the agent's output is not JSON, the report is invalid", () => {
  const scenario = given.a_report("Clean cycle.");
  given.the_agent_answers(scenario, "## Proposals\nNone.");
  when.the_report_is_checked(scenario);
  then.it_was_not_json(scenario);
});

test("when the whole output is one text with a local path, the errors name the report", () => {
  const scenario = given.a_report("Clean cycle.");
  given.the_agent_answers(scenario, '"see /Users/dev/notes"');
  when.the_report_is_checked(scenario);
  then.it_was_invalid_at(scenario, ["(report)", "(report)"]);
});

test("when fields are malformed, the report is invalid and names each one", () => {
  const scenario = given.a_report(" ");
  given.a_proposal(scenario, { title: "Layer", layer: "vibes" });
  given.a_proposal(scenario, { title: "Extra", extra: 1 });
  given.a_proposal(scenario, { title: "Evidence", evidence: [] });
  given.a_proposal(scenario, { title: "Repo", repo: "shop" });
  given.a_proposal(scenario, { title: "No paths", paths: [] });
  given.a_proposal(scenario, { title: "Absolute path", paths: ["/etc/passwd"] });
  given.a_proposal(scenario, { title: "Impact", impact: { level: "high" } });
  given.a_proposal(scenario, { title: "Effort", effort: { size: "XL", reason: "r" } });
  given.a_proposal(scenario, { title: "Effort reason", effort: { size: "S" } });
  given.an_unknown_report_field(scenario);
  when.the_report_is_checked(scenario);
  then.it_was_invalid_at(scenario, [
    "summary",
    "proposals[0].layer",
    "proposals[1]",
    "proposals[2].evidence",
    "proposals[3].repo",
    "proposals[4].paths",
    "proposals[5].paths[0]",
    "proposals[6].impact.reason",
    "proposals[7].effort.size",
    "proposals[8].effort.reason",
    "(report)",
  ]);
});

test("when a report breaks several rules, every error is listed", () => {
  const scenario = given.a_report("see ~/notes");
  given.a_proposal(scenario, { layer: "vibes" });
  given.a_proposal(scenario, { repo: "acme/docs" });
  given.a_proposal(scenario);
  given.a_proposal(scenario, { title: 7, repo: "acme/docs" });
  when.the_report_is_checked(scenario);
  then.it_was_invalid_at(scenario, [
    "proposals[0].layer",
    "proposals[3].title",
    "summary",
    "proposals[1].repo",
    "proposals[2]",
    "proposals[3].repo",
  ]);
});

test("when a text holds a local path or HTML, the report is invalid", () => {
  const scenario = given.a_report("see /Users/dev/notes");
  given.a_proposal(scenario, { title: "Checkout", problem: "in /srv/work/shop/src" });
  given.a_proposal(scenario, { title: "Home", change: "edit /srv/dev/.zshrc" });
  given.a_proposal(scenario, { title: "Use <b>bold</b>" });
  when.the_report_is_checked(scenario);
  then.it_was_invalid(scenario, [
    "summary: contains a local/absolute path",
    "proposals[0].problem: contains a local/absolute path",
    "proposals[1].change: contains a local/absolute path",
    "proposals[2].title: HTML/tags are not allowed",
  ]);
});

test("when a text quotes a placeholder in a code span, the report is valid", () => {
  const scenario = given.a_report("Kept `<number>` quoted.");
  given.a_proposal(scenario, { title: "Quote `<path>`" });
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Kept `<number>` quoted.", ["Quote `<path>`"]);
});

for (const summary of [
  "``<b>``",
  "`x`` <b> ``y`",
  "\\` `<path>`",
  "``a`<b>`b``",
  "`` x `<b>`",
  "a <`x`b",
  "a <`x`/b",
  "\\\\`<b>`",
  "`<path>\\`",
]) {
  test(`when a tag is inside a code span, the report is valid: ${summary}`, () => {
    const scenario = given.a_report(summary);
    when.the_report_is_checked(scenario);
    then.it_was_valid(scenario, summary, []);
  });
}

for (const summary of [
  "run gh pr view <number",
  "`<path>` then </b",
  "an <!-- x",
  "an <B> tag",
  "`<b>``",
  "``x` <b>",
  "`a``b` <b>",
  '<a title="`">`',
  "\\`<b>`",
  "\\\\`x` <b>",
  "\\` `x` <b>",
  "`` ` `` <b> `",
  "<!DOCTYPE html>",
]) {
  test(`when a text has a tag start outside a code span, the report is invalid: ${summary}`, () => {
    const scenario = given.a_report(summary);
    when.the_report_is_checked(scenario);
    then.it_was_invalid(scenario, ["summary: HTML/tags are not allowed"]);
  });
}

test("when the ticket itself caused a problem, the report is valid", () => {
  const scenario = given.a_report("Two catches.");
  given.a_proposal(scenario, { title: "Ask for the edge case", layer: "ticket-writing" });
  given.a_proposal(scenario, { title: "Refuse vague tickets", layer: "ticket-quality" });
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Two catches.", ["Ask for the edge case", "Refuse vague tickets"]);
});

test("when a proposal names a repo other than the PR's or the home repo, the report is invalid", () => {
  const scenario = given.a_report("Clean cycle.");
  given.a_proposal(scenario);
  given.a_proposal(scenario, { repo: "EduardBargues/software-factory-example-home-repo" });
  given.a_proposal(scenario, { repo: "acme/docs" });
  when.the_report_is_checked(scenario);
  then.it_was_invalid(scenario, [
    "proposals[2].repo: must be acme/shop or EduardBargues/software-factory-example-home-repo, not acme/docs",
  ]);
});

test("when a proposal writes its repo in another case, it lands in that repo", () => {
  const scenario = given.a_report("One catch.");
  given.a_proposal(scenario, { repo: "Acme/Shop" });
  when.the_report_is_checked(scenario);
  then.its_proposals_landed_in(scenario, ["acme/shop"]);
});

test("when the PR is in the home repo, an error names that repo once", () => {
  const scenario = given.a_report("One catch.");
  given.the_pr_is_in(scenario, "EduardBargues/software-factory-example-home-repo");
  given.a_proposal(scenario, { repo: "acme/docs" });
  when.the_report_is_checked(scenario);
  then.it_was_invalid(scenario, [
    "proposals[0].repo: must be EduardBargues/software-factory-example-home-repo, not acme/docs",
  ]);
});

test("when two proposals share a title and a repo, the report is invalid", () => {
  const scenario = given.a_report("Clean cycle.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, { title: "lint bans  bare except" });
  when.the_report_is_checked(scenario);
  then.it_was_invalid(scenario, ["proposals[1]: has the same title and repo as proposals[0]"]);
});

test("when two proposals share a title but not a repo, the report is valid", () => {
  const scenario = given.a_report("Clean cycle.");
  given.a_proposal(scenario);
  given.a_proposal(scenario, { repo: "EduardBargues/software-factory-example-home-repo" });
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Clean cycle.", ["Lint bans bare except", "Lint bans bare except"]);
});

test("when a caller asks for the schema, it gets the one reports are checked against", () => {
  const scenario = given.a_report("Clean cycle.");
  for (const field of FIELDS) given.a_proposal_without(scenario, field);
  when.the_schema_is_requested(scenario);
  then.the_schema_required(scenario, FIELDS);
  then.the_schema_told_the_agent(
    scenario,
    "none is left out",
    "except one already fixed or matching an out-of-scope record",
    "then each candidate dropped for matching an out-of-scope record and the record it matched",
    "List each proposal once",
    "the PR's own repo or EduardBargues/software-factory-example-home-repo",
  );
  when.the_report_is_checked(scenario);
  then.it_was_invalid_at(
    scenario,
    FIELDS.map((field, index) => `proposals[${index}].${field}`),
  );
});
