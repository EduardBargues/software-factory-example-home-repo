import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { NOT_BUILT, finishedExploreRun, toolResult } from "./dsl.ts";

test("a finished run is kept with its summary, for 30 days", NOT_BUILT, (t) => {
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

test(
  "an agent that exits with an error is kept as a failure, whatever the job reported",
  NOT_BUILT,
  (t) => {
    const run = finishedExploreRun(t);
    run.recordAgent({ exit_code: 1 });
    assert.equal(run.keep().result, "kept");
    assert.equal(run.keptSummary().outcome, "failure");
    assert.equal(run.keptSummary().detail, "the agent exited with code 1");
  },
);

test(
  "an agent cut off before it finished is kept as a failure that lasted until now",
  NOT_BUILT,
  (t) => {
    const run = finishedExploreRun(t);
    run.recordAgent({ exit_code: undefined, duration_ms: undefined });
    assert.equal(run.keep({ jobStatus: "cancelled" }).result, "kept");
    assert.equal(run.keptSummary().outcome, "failure");
    assert.equal(run.keptSummary().detail, "the agent did not finish (timed out or cancelled)");
    assert.equal(run.keptSummary().duration_ms, 300_000);
  },
);

test(
  "a job that fails after the agent succeeded is kept as a failure naming both",
  NOT_BUILT,
  (t) => {
    const run = finishedExploreRun(t);
    assert.equal(run.keep({ jobStatus: "failure" }).result, "kept");
    assert.equal(run.keptSummary().outcome, "failure");
    assert.equal(
      run.keptSummary().detail,
      "the job ended failure after the agent ran (verdict: easy-call)",
    );
  },
);

test("a failure the job reports keeps its detail and whether it posted", NOT_BUILT, (t) => {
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

test("a job that reports no outcome is kept as a failure", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  assert.equal(run.keep({ reportedOutcome: undefined, postedToGithub: false }).result, "kept");
  assert.equal(run.keptSummary().outcome, "failure");
  assert.equal(run.keptSummary().detail, "the job reported no outcome");
  assert.equal(run.keptSummary().posted, false);
});

test("an outcome detail over 300 characters is cut", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  assert.equal(run.keep({ outcomeDetail: "x".repeat(301) }).result, "kept");
  assert.equal(run.keptSummary().detail, "x".repeat(300));
});
