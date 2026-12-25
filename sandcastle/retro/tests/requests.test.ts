import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when a developer names only a PR, a dry run is requested", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "9");
  then.the_request_was(s, { kind: "dry-run", pr: "9", repo: null });
  when.the_developer_types(s, "--dry-run", "9");
  then.the_request_was(s, { kind: "dry-run", pr: "9", repo: null });
});

test("when a developer types --post, a post is requested", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "9", "--post");
  then.the_request_was(s, { kind: "post", pr: "9", repo: null });
});

test("when a developer types both --post and --dry-run, the request is refused", (t) => {
  const s = given.the_pr_will_be_closed(t);
  for (const flags of [
    ["--post", "--dry-run"],
    ["--dry-run", "--post"],
  ]) {
    when.the_developer_types(s, "9", ...flags);
    then.the_request_was(s, {
      kind: "refused",
      reason: "Choose --dry-run or --post, not both",
    });
  }
});

test("when a developer names the repo, the request holds it", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "--repo", "owner/child", "9");
  then.the_request_was(s, { kind: "dry-run", pr: "9", repo: "owner/child" });
});

test("when --repo is not followed by owner/name, the request is refused", (t) => {
  const s = given.the_pr_will_be_closed(t);
  for (const args of [["--repo"], ["--repo", ""], ["--repo", "--post"], ["--repo", "child"]]) {
    when.the_developer_types(s, "9", ...args);
    then.the_request_was(s, { kind: "refused", reason: "--repo needs owner/name" });
  }
});

test("when a developer names several PRs or repos, the request is refused, naming them", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "8", "9");
  then.the_request_was(s, { kind: "refused", reason: "Name one PR, not several: 8, 9" });
  when.the_developer_types(s, "9", "--repo", "owner/child", "--repo", "owner/hub");
  then.the_request_was(s, {
    kind: "refused",
    reason: "Name one repo, not several: owner/child, owner/hub",
  });
});

test("when a developer types a number no PR can have, the request is refused", (t) => {
  const s = given.the_pr_will_be_closed(t);
  for (const pr of ["0", "09"]) {
    when.the_developer_types(s, pr);
    then.the_request_was(s, { kind: "refused", reason: `Unknown argument: ${pr}` });
  }
});

test("when a developer names no PR, the request is refused with the usage", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "--post");
  then.the_request_was(s, {
    kind: "refused",
    reason: "Usage: node run-retro.ts <pr-number> [--repo owner/name] [--dry-run | --post]",
  });
});

test("when a developer types unknown arguments, the request is refused, naming the first", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_developer_types(s, "--force", "--quick");
  then.the_request_was(s, { kind: "refused", reason: "Unknown argument: --force" });
});

test("when the cloud asks for the schema, the schema is requested", (t) => {
  const s = given.the_pr_will_be_closed(t);
  when.the_cloud_types(s, "schema");
  then.the_request_was(s, { kind: "schema" });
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

test("when the cloud types a command that makes no sense, the request is refused with the usage", (t) => {
  const s = given.the_pr_will_be_closed(t);
  for (const args of [
    [],
    ["schema", "report.json"],
    ["file", "report.json", "origin.json"],
    ["render", "report.json"],
    ["render", "report.json", "body.md", "extra"],
    ["render", "", "body.md"],
    ["stage", "9", "owner/child"],
    ["stage", "nine", "owner/child", "origin.json"],
    ["stage", "9", "child", "origin.json"],
    ["stage", "9", "owner/child", ""],
    ["stage", "9", "owner/child", "origin.json", "extra"],
    ["post", "report.json"],
    ["post", "report.json", ""],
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
