import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const HOME_REPO = "EduardBargues/software-factory-example-home-repo";

test("when a proposal is worth building, it is filed in its own repo and linked to the retro ticket", async (t) => {
  const scenario = given.a_report_to_file(t, "Two catches.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, { title: "Skill names the seam", repo: HOME_REPO });
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [
    { repo: "acme/shop", number: 101 },
    { repo: HOME_REPO, number: 102 },
  ]);
  const labels = ["retro", "impact:medium", "effort:S"];
  then.the_retro_ticket_held(scenario, [
    { repo: "acme/shop", title: "Lint bans bare except", labels },
    { repo: HOME_REPO, title: "Skill names the seam", labels },
  ]);
  then.the_sub_issue_said(scenario, "Lint bans bare except", "- **Repo:** acme/shop");
  then.the_sub_issue_said(
    scenario,
    "Skill names the seam",
    `- **Repo:** ${HOME_REPO}`,
    "- **Problem:** Review fixed a bare except the implementer wrote.",
    "- **Change:** Enable ruff rule E722 in pyproject.toml.",
    'From the retro of acme/shop#7 "Poll skips closed issues", PR acme/shop#9 "Skip closed issues".',
  );
});

test("when a proposal isn't worth building, it stays in the retro ticket in full", async (t) => {
  const scenario = given.a_report_to_file(t, "Two catches.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, {
    title: "Rename one helper",
    problem: "A helper's name misled the reviewer.",
    evidence: [{ cites: "review run 124", happened: "asked what the helper does" }],
    change: "Rename the helper.",
    paths: ["src/app/poll.py"],
    impact: { level: "low", reason: "one question per review" },
    effort: { size: "S", reason: "one rename" },
    worth_a_ticket: false,
  });
  await when.the_report_is_filed(scenario);
  then.the_sub_issues_were_filed(scenario, [{ repo: "acme/shop", number: 101 }]);
  then.the_retro_ticket_said(
    scenario,
    "<details><summary>Rename one helper — impact low · effort S</summary>",
    "**Impact: low** — one question per review · **Effort: S** — one rename",
    "- **Problem:** A helper's name misled the reviewer.",
    "  - review run 124: asked what the helper does",
    "- **Change:** Rename the helper.",
    "- **Paths:** `src/app/poll.py`",
  );
});

test("when filing is done, the retro ticket lists every proposal in ranked order", async (t) => {
  const scenario = given.a_report_to_file(t, "Four catches.");
  given.a_priced_proposal(scenario, "Skipped", { impact: "high", effort: "S", worth: false });
  given.a_priced_proposal(scenario, "Slow win", { impact: "high", effort: "L", worth: true });
  given.a_priced_proposal(scenario, "Small win", { impact: "low", effort: "S", worth: true });
  given.a_priced_proposal(scenario, "Quick win", { impact: "high", effort: "S", worth: true });
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_listed(scenario, [
    "### Worth building",
    '1. acme/shop#101 "Quick win" — impact high · effort S',
    '1. acme/shop#102 "Slow win" — impact high · effort L',
    '1. acme/shop#103 "Small win" — impact low · effort S',
    "### Not worth building",
    "<details><summary>Skipped — impact high · effort S</summary>",
  ]);
  then.the_retro_ticket_said(
    scenario,
    "- **Problem:** Four catches.",
    "- **Impact:** high",
    "- **Effort:** L",
    "- PR: https://github.com/acme/shop/pull/9 (merged)",
  );
  then.the_retro_ticket_was_labelled(scenario, [
    "retro",
    "impact:high",
    "effort:L",
    "factory-aspect:quality",
  ]);
});

test("when no proposal is worth building, the retro ticket says so above the rest", async (t) => {
  const scenario = given.a_report_to_file(t, "One small catch.");
  given.a_priced_proposal(scenario, "Skipped", { impact: "low", effort: "S", worth: false });
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_filed(scenario, 100);
  then.github_holds_only(scenario, 'Retro: #7 "Poll skips closed issues"');
  then.the_retro_ticket_listed(scenario, [
    "### Worth building",
    "None worth building.",
    "### Not worth building",
    "<details><summary>Skipped — impact low · effort S</summary>",
  ]);
});

test("when a proposal touches a protected path, it is filed for a human", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, {
    title: "CI runs the lint",
    paths: ["src/app/poll.py", ".github/workflows/ci.yml"],
  });
  await when.the_report_is_filed(scenario);
  then.the_sub_issue_said(
    scenario,
    "CI runs the lint",
    "**For a human.** It touches a protected path (`.github/workflows/ci.yml`): build it by hand and never label it for the pipeline.",
  );
  then.the_retro_ticket_listed(scenario, [
    "### Worth building",
    '1. acme/shop#101 "CI runs the lint" — impact medium · effort S · for a human',
  ]);
});

test("when a report is filed, the retro ticket comes first, each sub-issue is linked at once and the list comes last", async (t) => {
  const scenario = given.a_report_to_file(t, "Two catches.");
  given.a_proposal(scenario, { title: "Lint bans bare except" });
  given.a_proposal(scenario, { title: "Skill names the seam" });
  await when.the_report_is_filed(scenario);
  then.github_was_written_in_order(scenario, [
    "created acme/shop#100",
    "created acme/shop#101",
    "linked acme/shop#101",
    "created acme/shop#102",
    "linked acme/shop#102",
    "rewrote acme/shop#100",
  ]);
  then.the_retro_ticket_began_without_a_list(
    scenario,
    "- **Problem:** Two catches.",
    "- PR: https://github.com/acme/shop/pull/9 (merged)",
  );
});

test("when proposals improve several aspects, the retro ticket carries those of the ones worth building", async (t) => {
  const scenario = given.a_report_to_file(t, "Three catches.");
  given.a_proposal(scenario, { title: "Cheaper runs", aspects: ["cost", "autonomy"] });
  given.a_proposal(scenario, { title: "Shorter prompt", aspects: ["cost"] });
  given.a_proposal(scenario, { title: "Skipped", aspects: ["security"], worth_a_ticket: false });
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_was_labelled(scenario, [
    "retro",
    "impact:medium",
    "effort:S",
    "factory-aspect:autonomy",
    "factory-aspect:cost",
  ]);
});

test("when a tag is split across two texts on one line, it can't render as HTML", async (t) => {
  const scenario = given.a_report_to_file(t, "One catch.");
  given.a_proposal(scenario, {
    impact: { level: "low", reason: "x `" },
    effort: { size: "S", reason: "`<b>` y" },
    worth_a_ticket: false,
  });
  await when.the_report_is_filed(scenario);
  then.the_retro_ticket_said(scenario, "**Effort: S** — `<\u200bb>` y");
});
