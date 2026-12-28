import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when a repo has no record file, it is reported as having no records", {
  expectFailure: /not implemented/,
}, async () => {
  const scenario = given.no_child_repos();
  given.a_repo_without_a_file(scenario, "acme/shop");
  await when.the_range_is_shown(scenario);
  then.the_repos_are(scenario, [{ repo: "acme/shop", result: "no-records" }]);
  then.the_prs_are(scenario, []);
});

test("when a repo's record file is empty, it is reported as having no records", {
  expectFailure: /not implemented/,
}, async () => {
  const scenario = given.no_child_repos();
  given.a_repo_whose_file_is(scenario, "acme/shop", "\n");
  await when.the_range_is_shown(scenario);
  then.the_repos_are(scenario, [{ repo: "acme/shop", result: "no-records" }]);
});

test("when GitHub fails for one repo, the other repos are still shown", {
  expectFailure: /not implemented/,
}, async () => {
  const scenario = given.no_child_repos();
  given.a_repo_github_fails_for(scenario, "acme/shop", 503);
  given.a_repo_with_records(scenario, "acme/bot", [{}]);
  await when.the_range_is_shown(scenario);
  then.the_repos_are(scenario, [
    { repo: "acme/shop", result: "failed", error: "GitHub answered 503" },
    { repo: "acme/bot", result: "loaded" },
  ]);
  then.the_prs_are(scenario, ["acme/bot/pull/1"]);
});

test("when a repo can't be reached, the reason is reported", {
  expectFailure: /not implemented/,
}, async () => {
  const scenario = given.no_child_repos();
  given.a_repo_that_cannot_be_reached(scenario, "acme/shop");
  await when.the_range_is_shown(scenario);
  then.the_repos_are(scenario, [{ repo: "acme/shop", result: "failed", error: "Failed to fetch" }]);
});

const RECORD = { ticket: 1, pr: 2, outcome: "merged", finished_at: "2026-12-01T10:00:00Z" };

for (const [problem, line] of [
  ["is not JSON", "{"],
  ["is not an object", "null"],
  ["has no ticket", JSON.stringify({ ...RECORD, ticket: undefined })],
  ["has no PR", JSON.stringify({ ...RECORD, pr: "2" })],
  ["has an unknown outcome", JSON.stringify({ ...RECORD, outcome: "open" })],
  ["has no finish time", JSON.stringify({ ...RECORD, finished_at: "soon" })],
]) {
  test(`when a line ${problem}, the repo fails and the line is named`, {
    expectFailure: /not implemented/,
  }, async () => {
    const scenario = given.no_child_repos();
    given.a_repo_whose_file_is(scenario, "acme/shop", `${JSON.stringify(RECORD)}\n${line}\n`);
    await when.the_range_is_shown(scenario);
    then.the_repos_are(scenario, [
      { repo: "acme/shop", result: "failed", error: "line 2 is not a ticket record" },
    ]);
    then.the_prs_are(scenario, []);
  });
}
