import { test } from "node:test";
import assert from "node:assert/strict";
import { GITHUB_TOKEN, assertRefused, finishedExploreRun, keyMarker, toolResult } from "./dsl.ts";

const SECRETS = {
  anthropic: "sk-ant-oat01-FAKEFAKEFAKEFAKE_fake-0000",
  github: GITHUB_TOKEN,
  slack: "xoxb-0000000000-FAKEfakeFAKE",
  aws: `AKIA${"F".repeat(16)}`,
  jwt: ["eyJFAKEFAKE", "eyJFAKEFAKE", "FAKEFAKE"].join("."),
  "private-key": `${keyMarker("BEGIN")}\nMIIfake\n${keyMarker("END")}`,
};

for (const [kind, secret] of Object.entries(SECRETS)) {
  test(`a secret in the transcript is redacted and counted: ${kind}`, (t) => {
    const run = finishedExploreRun(t);
    run.recordTranscript(toolResult(`first\n${secret}\nlast`));
    const retention = run.keep();
    assert.ok(retention.result === "kept", JSON.stringify(retention));
    assert.deepEqual(retention.redactedSecrets, { [kind]: 1 });
    assert.equal(run.keptTranscript(), toolResult(`first\n<redacted:${kind}>\nlast`));
  });
}

test("a secret in the outcome detail is redacted and counted", (t) => {
  const run = finishedExploreRun(t);
  const retention = run.keep({ outcomeDetail: `push refused for ${GITHUB_TOKEN}` });
  assert.ok(retention.result === "kept", JSON.stringify(retention));
  assert.deepEqual(retention.redactedSecrets, { github: 1 });
  assert.equal(run.keptSummary().detail, "push refused for <redacted:github>");
});

test("a private key with no end in the transcript means nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(toolResult(`${keyMarker("BEGIN")}\nMIIfake`));
  assertRefused(run, run.keep(), "unredactable-transcript", "a private key with no end marker");
});

test("a private key with no beginning in the transcript means nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(toolResult(`MIIfake\n${keyMarker("END")}`));
  assertRefused(run, run.keep(), "unredactable-transcript", "a private key with no start marker");
});

test("a private key split over two transcript lines means nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(
    toolResult(`${keyMarker("BEGIN")}\nMIIfake`),
    toolResult(`MIIfake\n${keyMarker("END")}`),
  );
  assertRefused(
    run,
    run.keep(),
    "unredactable-transcript",
    "a private key with no end marker",
    "a private key with no start marker",
  );
});

test("part of a private key in the outcome detail means nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  const retention = run.keep({ outcomeDetail: `${keyMarker("BEGIN")} MIIfake` });
  assertRefused(run, retention, "unsafe-outcome-detail", "a private key with no end marker");
});

test("HTML in the outcome detail means nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  const retention = run.keep({ outcomeDetail: "<b>easy-call</b>" });
  assertRefused(run, retention, "unsafe-outcome-detail", "HTML");
});

test("a local path in the outcome detail means nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  const retention = run.keep({ outcomeDetail: "see /home/runner/work/x.py" });
  assertRefused(run, retention, "unsafe-outcome-detail", "path");
});

test("a private key split over two texts of one transcript line means nothing is kept", (t) => {
  const run = finishedExploreRun(t);
  const text = (content: string) => ({ type: "text", text: content });
  const content = [text(`${keyMarker("BEGIN")}\nMIIfake`), text(`MIIfake\n${keyMarker("END")}`)];
  run.recordTranscript(JSON.stringify({ type: "assistant", message: { content } }));
  assertRefused(
    run,
    run.keep(),
    "unredactable-transcript",
    "a private key with no end marker",
    "a private key with no start marker",
  );
});

test("thousands of key beginnings in one line are refused without a stall", (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(toolResult(keyMarker("BEGIN").repeat(20_000)));
  const started = performance.now();
  assertRefused(run, run.keep(), "unredactable-transcript", "a private key with no end marker");
  assert.ok(performance.now() - started < 5000);
});
