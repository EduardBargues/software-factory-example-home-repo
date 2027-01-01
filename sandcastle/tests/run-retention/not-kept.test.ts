import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { assertRefused, finishedExploreRun } from "./dsl.ts";

test("invalid job details are refused, naming each one", (t) => {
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

test("an outcome the task can't end in is refused, even when the agent failed", (t) => {
  const run = finishedExploreRun(t);
  run.recordAgent({ exit_code: 1 });
  const retention = run.keep({ reportedOutcome: "pr-opened" });
  assertRefused(run, retention, "invalid-run-end", "reportedOutcome");
});

for (const [task, kind, reportedOutcome] of [
  ["explore", "pr", "verdict"],
  ["implement", "pr", "committed"],
  ["review", "issue", "review-ready"],
] as const) {
  test(`${task} on a ${kind} is refused as a target of the wrong kind`, (t) => {
    const run = finishedExploreRun(t);
    run.recordAgent({ task });
    const retention = run.keep({ target: { kind, number: 30 }, reportedOutcome });
    assertRefused(run, retention, "invalid-run-end", `target.kind: ${task} can't run on a ${kind}`);
  });
}

test("an agent record that is not JSON is refused", (t) => {
  const run = finishedExploreRun(t);
  run.recordAgentAs("{");
  assertRefused(run, run.keep(), "invalid-agent-record", "not valid JSON");
});

test("an agent record with invalid fields is refused, naming each one", (t) => {
  const run = finishedExploreRun(t);
  run.recordAgent({
    task: "deploy",
    model: "",
    started_at: "yesterday",
    duration_ms: -1,
    exit_code: "0",
  });
  assertRefused(
    run,
    run.keep(),
    "invalid-agent-record",
    "task",
    "model",
    "started_at",
    "duration_ms",
    "exit_code",
  );
});

for (const fileName of ["agent.json", "transcript.jsonl"]) {
  test(`a recorded run without its ${fileName} is not kept`, (t) => {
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

test("a run that can only be written in part is not kept", (t) => {
  const run = finishedExploreRun(t);
  mkdirSync(join(run.artifactFolder, "transcript.jsonl"));
  const retention = run.keep();
  assert.ok(retention.result === "failed", JSON.stringify(retention));
  assert.equal(retention.failure.reason, "unwritable-artifact");
  assert.match(retention.failure.error, /EISDIR/);
  assert.ok(!readdirSync(run.artifactFolder).includes("run-summary.json"));
});

test("a model that holds HTML or a local path is refused", (t) => {
  for (const model of ["<b>claude</b>", "/home/runner/claude"]) {
    const run = finishedExploreRun(t);
    run.recordAgent({ model });
    assertRefused(run, run.keep(), "invalid-agent-record", "model");
  }
});

test("a recorded transcript that is there but can't be read is not kept", (t) => {
  const run = finishedExploreRun(t);
  rmSync(join(run.recordedRunFolder, "transcript.jsonl"));
  mkdirSync(join(run.recordedRunFolder, "transcript.jsonl"));
  const retention = run.keep();
  assert.ok(retention.result === "failed", JSON.stringify(retention));
  assert.equal(retention.failure.reason, "unreadable-recorded-run");
  assert.deepEqual(readdirSync(run.artifactFolder), []);
});

test("a repo that is more than owner/name is refused", (t) => {
  for (const repo of ["https://github.com/acme/shop", "acme/shop issue"]) {
    const run = finishedExploreRun(t);
    assertRefused(run, run.keep({ repo }), "invalid-run-end", "repo");
  }
});

test("an agent record that is not an object is refused", (t) => {
  const run = finishedExploreRun(t);
  run.recordAgentAs("[]");
  assertRefused(run, run.keep(), "invalid-agent-record", "record: ");
});

test("a run whose artifact folder is gone is not kept", (t) => {
  const run = finishedExploreRun(t);
  rmSync(run.artifactFolder, { recursive: true });
  const retention = run.keep();
  assert.ok(retention.result === "failed", JSON.stringify(retention));
  assert.equal(retention.failure.reason, "unwritable-artifact");
});

test("a cut-off run whose clock fails throws the clock's error, and nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  run.recordAgent({ exit_code: undefined, duration_ms: undefined });
  const brokenClock = (): Date => {
    throw new Error("the clock broke");
  };
  assert.throws(() => run.keep({}, brokenClock), /the clock broke/);
  assert.deepEqual(readdirSync(run.artifactFolder), []);
});
