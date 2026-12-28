import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { NOT_BUILT, assertRefused, finishedExploreRun } from "./dsl.ts";

test("invalid job details are refused, naming each one", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  const retention = run.keep({
    repo: "shop",
    target: { kind: "issue", number: 0 },
    workflowRun: { id: Number.NaN, attempt: 0 },
    jobStatus: "",
  });
  assertRefused(
    run,
    retention,
    "invalid-run-end",
    "repo",
    "target.number",
    "workflowRun.id",
    "workflowRun.attempt",
    "jobStatus",
  );
});

test("an outcome the task can't end in is refused, even when the agent failed", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordAgent({ exit_code: 1 });
  const retention = run.keep({ reportedOutcome: "pr-opened" });
  assertRefused(run, retention, "invalid-run-end", "reportedOutcome");
});

test("a target of the wrong kind for the task is refused", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  const retention = run.keep({ target: { kind: "pr", number: 30 } });
  assertRefused(run, retention, "invalid-run-end", "target.kind");
});

test("an agent record that is not JSON is refused", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordAgentAs("{");
  assertRefused(run, run.keep(), "invalid-agent-record", "not valid JSON");
});

test("an agent record with invalid fields is refused, naming each one", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordAgent({ task: "deploy", model: "" });
  assertRefused(run, run.keep(), "invalid-agent-record", "task", "model");
});

for (const fileName of ["agent.json", "transcript.jsonl"]) {
  test(`a recorded run without its ${fileName} is not kept`, NOT_BUILT, (t) => {
    const run = finishedExploreRun(t);
    rmSync(join(run.recordedRunFolder, fileName));
    const retention = run.keep();
    assert.ok(retention.result === "failed", JSON.stringify(retention));
    assert.ok(retention.failure.reason === "unreadable-recorded-run");
    assert.equal(retention.failure.fileName, fileName);
    assert.match(retention.failure.error, /ENOENT/);
    assert.deepEqual(readdirSync(run.artifactFolder), []);
  });
}

test("a run that can only be written in part is not kept", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  mkdirSync(join(run.artifactFolder, "transcript.jsonl"));
  const retention = run.keep();
  assert.ok(retention.result === "failed", JSON.stringify(retention));
  assert.equal(retention.failure.reason, "unwritable-artifact");
  assert.match(retention.failure.error, /EISDIR/);
  assert.ok(!readdirSync(run.artifactFolder).includes("run-summary.json"));
});
