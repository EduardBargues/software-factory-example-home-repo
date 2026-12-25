import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when the cloud asks for the report schema, it gets the one reports are checked against", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  await when.the_cloud_runs_the_report_command(s, "schema");
  then.it_exited_with(s, 0);
  then.it_printed_the_report_schema(s);
});

test("when the cloud stages a cycle and posts its report, it prints only the retro ticket's URL", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose_a_change(s);
  await when.the_cloud_stages_the_cycle(s);
  then.it_exited_with(s, 0);
  then.the_pr_was_read_from(s, ["-R", "owner/child"]);
  then.the_origin_file_named(s, {
    ticket: 7,
    pr: 9,
    runs: ["run-explore-7-1-1", "run-implement-7-2-1", "run-review-9-3-1"],
  });
  await when.the_cloud_posts_the_report(s);
  then.it_exited_with(s, 0);
  then.it_printed_only(s, "https://github.com/owner/child/issues/101\n");
  then.it_reported(
    s,
    "filed https://github.com/owner/child/issues/101 with 1 sub-issues, 0 seen before\n",
  );
  then.github_received(s, [
    "repos/owner/child/issues",
    "repos/owner/child/issues",
    "repos/owner/child/issues/101/sub_issues",
  ]);
});

test("when the cloud posts an invalid report, nothing is filed", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(s, { change: "see /opt/dev/notes" });
  await when.the_cloud_stages_the_cycle(s);
  await when.the_cloud_posts_the_report(s);
  then.it_exited_with(s, 1);
  then.it_reported(s, "the retro report is INVALID:\n  - proposals[0].change: ");
  then.it_printed_only(s, "");
  then.nothing_was_filed(s);
});

test("when the cloud's filing fails, the error names what was already posted", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose_a_change(s);
  given.github_will_refuse_to(s, "link a sub-issue", "gh: Validation Failed (HTTP 422)");
  await when.the_cloud_stages_the_cycle(s);
  await when.the_cloud_posts_the_report(s);
  then.it_exited_with(s, 1);
  then.it_reported(s, "sub_issue_id=1000; already posted: https://github.com/owner/child/");
  then.it_printed_only(s, "");
});

test("when the cloud runs an unknown command, it gets the usage", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  await when.the_cloud_runs_the_report_command(s, "file", "report.json");
  then.it_exited_with(s, 2);
  then.it_reported(s, "usage: retro-report-cli.ts schema | render <report-file> <body-file> |");
});

test("when a report command lacks a file, it gets the usage and files nothing", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  await when.the_cloud_runs_the_report_command(s, "post", "report.json");
  then.it_exited_with(s, 2);
  then.it_reported(s, "usage: retro-report-cli.ts");
  then.nothing_was_filed(s);
});
