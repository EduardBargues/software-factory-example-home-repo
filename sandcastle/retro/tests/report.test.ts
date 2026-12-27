import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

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
  const scenario = given.a_report_without_proposals();
  given.the_summary_reads(scenario, "Five catches.");
  given.a_priced_proposal(scenario, "low-S", { impact: "low", effort: "S", worth: true });
  given.a_priced_proposal(scenario, "high-L", { impact: "high", effort: "L", worth: true });
  given.a_priced_proposal(scenario, "high-S", { impact: "high", effort: "S", worth: true });
  given.a_priced_proposal(scenario, "skip-high-S", { impact: "high", effort: "S", worth: false });
  given.a_priced_proposal(scenario, "medium-M", { impact: "medium", effort: "M", worth: true });
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Five catches.", [
    "high-S",
    "high-L",
    "medium-M",
    "low-S",
    "skip-high-S",
  ]);
});

test("when a report has no proposals, it is valid", () => {
  const scenario = given.a_report_without_proposals();
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Clean cycle.", []);
});

test("when the agent's output is not JSON, the report is invalid", () => {
  const scenario = given.a_report_without_proposals();
  given.the_agent_answers(scenario, "## Proposals\nNone.");
  when.the_report_is_checked(scenario);
  then.it_was_not_json(scenario);
});

test("when fields are malformed, the report is invalid and names each one", () => {
  const scenario = given.a_report_without_proposals();
  given.the_summary_reads(scenario, " ");
  given.a_proposal(scenario, { title: "Layer", layer: "vibes" });
  given.a_proposal(scenario, { title: "Extra", extra: 1 });
  given.a_proposal(scenario, { title: "Evidence", evidence: [] });
  given.a_proposal(scenario, { title: "Repo", repo: "shop" });
  given.a_proposal(scenario, { title: "No paths", paths: [] });
  given.a_proposal(scenario, { title: "Absolute path", paths: ["/etc/passwd"] });
  given.a_proposal(scenario, { title: "Impact", impact: { level: "high" } });
  given.a_proposal(scenario, { title: "Effort", effort: { size: "XL", reason: "r" } });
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
  ]);
});

test("when a report breaks several rules, every error is listed", () => {
  const scenario = given.a_report_without_proposals();
  given.the_summary_reads(scenario, "see ~/notes");
  given.a_proposal(scenario, { layer: "vibes" });
  given.a_proposal(scenario, { repo: "acme/docs" });
  given.a_proposal(scenario);
  when.the_report_is_checked(scenario);
  then.it_was_invalid_at(scenario, [
    "proposals[0].layer",
    "summary",
    "proposals[1].repo",
    "proposals[2]",
  ]);
});

test("when a text holds a local path or HTML, the report is invalid", () => {
  const scenario = given.a_report_without_proposals();
  given.the_summary_reads(scenario, "see /Users/dev/notes");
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

test("when a proposal names a repo other than the PR's or the home repo, the report is invalid", () => {
  const scenario = given.a_report_without_proposals();
  given.a_proposal(scenario);
  given.a_proposal(scenario, { repo: "EduardBargues/software-factory-example-home-repo" });
  given.a_proposal(scenario, { repo: "acme/docs" });
  when.the_report_is_checked(scenario);
  then.it_was_invalid(scenario, [
    "proposals[2].repo: must be acme/shop or EduardBargues/software-factory-example-home-repo, not acme/docs",
  ]);
});

test("when two proposals share a title and a repo, the report is invalid", () => {
  const scenario = given.a_report_without_proposals();
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, { title: "lint bans  bare except" });
  when.the_report_is_checked(scenario);
  then.it_was_invalid(scenario, ["proposals[1]: has the same title and repo as proposals[0]"]);
});

test("when two proposals share a title but not a repo, the report is valid", () => {
  const scenario = given.a_report_without_proposals();
  given.a_proposal(scenario);
  given.a_proposal(scenario, { repo: "EduardBargues/software-factory-example-home-repo" });
  when.the_report_is_checked(scenario);
  then.it_was_valid(scenario, "Clean cycle.", ["Lint bans bare except", "Lint bans bare except"]);
});

test("when a caller asks for the schema, it gets the one reports are checked against", () => {
  const scenario = given.a_report_without_proposals();
  for (const field of FIELDS) given.a_proposal_without(scenario, field);
  when.the_schema_is_requested(scenario);
  then.the_schema_required(scenario, FIELDS);
  then.the_schema_told_the_agent(
    scenario,
    "none is left out",
    "List each proposal once",
    "the PR's own repo or EduardBargues/software-factory-example-home-repo",
  );
  when.the_report_is_checked(scenario);
  then.it_was_invalid_at(
    scenario,
    FIELDS.map((field, index) => `proposals[${index}].${field}`),
  );
});
