import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when a developer names only a PR, a dry run is requested", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "9");
  then.the_request_was(s, { kind: "dry-run", pr: "9", repo: null });
  when.the_developer_types(s, "--dry-run", "9");
  then.the_request_was(s, { kind: "dry-run", pr: "9", repo: null });
});

test("when a developer types --post, a post is requested, even beside --dry-run", (t) => {
  const s = given.the_pr_will_be_closed(t);
  for (const flags of [["--post"], ["--post", "--dry-run"], ["--dry-run", "--post"]]) {
    when.the_developer_types(s, "9", ...flags);
    then.the_request_was(s, { kind: "post", pr: "9", repo: null });
  }
});

test("when a developer names the repo, the request holds it", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "--repo", "owner/child", "9");
  then.the_request_was(s, { kind: "dry-run", pr: "9", repo: "owner/child" });
});

test("when a developer types --repo without a value, the request holds no repo", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "9", "--repo");
  then.the_request_was(s, { kind: "dry-run", pr: "9", repo: null });
});

test("when a developer types several numbers, the last one is the PR", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "8", "09");
  then.the_request_was(s, { kind: "dry-run", pr: "09", repo: null });
});

test("when a developer names no PR, the request is refused with the usage", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "--post");
  then.the_request_was(s, {
    kind: "refused",
    reason: "Usage: node run-retro.ts <pr-number> [--repo owner/name] [--post]",
  });
});

test("when a developer types unknown arguments, the request is refused, naming the first", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "--force", "--quick");
  then.the_request_was(s, { kind: "refused", reason: "Unknown argument: --force" });
});

test("when the cloud asks for the schema, extra arguments are ignored", (t) => {
  const s = given.the_pr_will_be_closed(t);
  for (const extra of [[], ["report.json"]]) {
    when.the_cloud_types(s, "schema", ...extra);
    then.the_request_was(s, { kind: "schema" });
  }
});

test("when the cloud types a whole command, the request names each argument", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_cloud_types(s, "render", "report.json", "body.md");
  then.the_request_was(s, { kind: "render", reportFile: "report.json", bodyFile: "body.md" });
  when.the_cloud_types(s, "stage", "9", "owner/child", "origin.json");
  then.the_request_was(s, {
    kind: "stage",
    pr: "9",
    repo: "owner/child",
    originFile: "origin.json",
  });
  when.the_cloud_types(s, "post", "report.json", "origin.json");
  then.the_request_was(s, { kind: "post", reportFile: "report.json", originFile: "origin.json" });
});

test("when the cloud types an empty argument, it still counts as one", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_cloud_types(s, "post", "report.json", "");
  then.the_request_was(s, { kind: "post", reportFile: "report.json", originFile: "" });
});

test("when the cloud types an unknown command or the wrong number of arguments, the request is refused with the usage", (t) => {
  const s = given.the_pr_will_be_closed(t);
  for (const args of [
    [],
    ["file", "report.json", "origin.json"],
    ["render", "report.json"],
    ["render", "report.json", "body.md", "extra"],
    ["stage", "9", "owner/child"],
    ["stage", "9", "owner/child", "origin.json", "extra"],
    ["post", "report.json"],
    ["post", "report.json", "origin.json", "extra"],
  ]) {
    when.the_cloud_types(s, ...args);
    then.the_request_was(s, {
      kind: "refused",
      reason:
        "usage: retro-report-cli.ts schema | render <report-file> <body-file> | stage <pr> <repo> <origin-file> | post <report-file> <origin-file>",
    });
  }
});
