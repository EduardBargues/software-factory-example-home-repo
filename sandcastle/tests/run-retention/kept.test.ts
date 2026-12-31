import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { toolResult } from "../fakes/session.ts";
import { GITHUB_TOKEN, finishedExploreRun } from "./dsl.ts";

test("a finished run is kept with its summary, for 30 days", (t) => {
  const run = finishedExploreRun(t);
  assert.deepEqual(run.keep(), {
    result: "kept",
    artifactName: "run-explore-30-9001-2",
    retentionDays: 30,
    redactedSecrets: {},
  });
  assert.deepEqual(readdirSync(run.artifactFolder).toSorted(), [
    "run-summary.json",
    "transcript.jsonl",
  ]);
  assert.deepEqual(run.keptSummary(), {
    schema_version: 1,
    task: "explore",
    runner: "cloud",
    repo: "acme/shop",
    target: { kind: "issue", number: 30 },
    model: "claude-haiku-4-5-20251001",
    started_at: "2026-12-23T00:00:00.000Z",
    duration_ms: 42_000,
    outcome: "verdict",
    detail: "easy-call",
    posted: true,
  });
  assert.equal(run.keptTranscript(), toolResult("a file"));
});

test("an agent that exits with an error is kept as a failure, whatever the job reported", (t) => {
  const run = finishedExploreRun(t);
  run.recordAgent({ exit_code: 137 });
  assert.equal(run.keep({ outcomeDetail: "<b>easy-call</b>" }).result, "kept");
  assert.equal(run.keptSummary().outcome, "failure");
  assert.equal(run.keptSummary().detail, "the agent exited with code 137");
});

test("an agent cut off before it finished is kept as a failure that lasted until now", (t) => {
  const run = finishedExploreRun(t);
  run.recordAgent({ exit_code: undefined, duration_ms: undefined });
  assert.equal(run.keep({ jobStatus: "cancelled" }).result, "kept");
  assert.equal(run.keptSummary().outcome, "failure");
  assert.equal(run.keptSummary().detail, "the agent did not finish (timed out or cancelled)");
  assert.equal(run.keptSummary().duration_ms, 300_000);
});

for (const jobStatus of ["failure", "cancelled"]) {
  test(`a job that ends in ${jobStatus} after the agent succeeded is kept as a failure naming both`, (t) => {
    const run = finishedExploreRun(t);
    assert.equal(run.keep({ jobStatus }).result, "kept");
    assert.equal(run.keptSummary().outcome, "failure");
    assert.equal(
      run.keptSummary().detail,
      `the job ended ${jobStatus} after the agent ran (verdict: easy-call)`,
    );
  });
}

for (const [task, kind, reportedOutcome] of [
  ["implement", "issue", "committed"],
  ["implement", "issue", "pr-opened"],
  ["review", "pr", "review-ready"],
  ["review", "pr", "review-blocked"],
  ["retro", "pr", "report"],
  ["retro", "issue", "report"],
]) {
  test(`${task} on its ${kind} is kept as ${reportedOutcome}`, (t) => {
    const run = finishedExploreRun(t);
    run.recordAgent({ task });
    const retention = run.keep({ target: { kind, number: 7 }, reportedOutcome });
    assert.ok(retention.result === "kept", JSON.stringify(retention));
    assert.equal(retention.artifactName, `run-${task}-7-9001-2`);
    assert.equal(run.keptSummary().task, task);
    assert.deepEqual(run.keptSummary().target, { kind, number: 7 });
    assert.equal(run.keptSummary().outcome, reportedOutcome);
  });
}

test("a failure the job reports keeps its detail and whether it posted", (t) => {
  const run = finishedExploreRun(t);
  const retention = run.keep({
    jobStatus: "failure",
    reportedOutcome: "failure",
    outcomeDetail: "filing stopped part-way",
    postedToGithub: true,
  });
  assert.equal(retention.result, "kept");
  assert.equal(run.keptSummary().outcome, "failure");
  assert.equal(run.keptSummary().detail, "filing stopped part-way");
  assert.equal(run.keptSummary().posted, true);
});

test("a job that reports no outcome is kept as a failure", (t) => {
  const run = finishedExploreRun(t);
  assert.equal(run.keep({ reportedOutcome: undefined, postedToGithub: false }).result, "kept");
  assert.equal(run.keptSummary().outcome, "failure");
  assert.equal(run.keptSummary().detail, "the job reported no outcome");
  assert.equal(run.keptSummary().posted, false);
});

test("an outcome detail over 300 characters is cut", (t) => {
  const run = finishedExploreRun(t);
  assert.equal(run.keep({ outcomeDetail: "x".repeat(301) }).result, "kept");
  assert.equal(run.keptSummary().detail, "x".repeat(300));
});

test("a failure the job reports without a detail says the job failed", (t) => {
  const run = finishedExploreRun(t);
  assert.equal(run.keep({ reportedOutcome: "failure", outcomeDetail: "" }).result, "kept");
  assert.equal(run.keptSummary().detail, "the job failed");
});

test("a secret on the cut of a long outcome detail leaves no part of it", (t) => {
  const run = finishedExploreRun(t);
  const before = "x".repeat(280);
  assert.equal(run.keep({ outcomeDetail: `${before}${GITHUB_TOKEN}` }).result, "kept");
  assert.equal(run.keptSummary().detail, `${before}<redacted:github>`);
});

test("HTML in the part of a long outcome detail that is cut off changes nothing", (t) => {
  const run = finishedExploreRun(t);
  assert.equal(run.keep({ outcomeDetail: `${"x".repeat(300)}<b>` }).result, "kept");
  assert.equal(run.keptSummary().detail, "x".repeat(300));
});
