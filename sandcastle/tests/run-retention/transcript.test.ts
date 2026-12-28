import { test } from "node:test";
import assert from "node:assert/strict";
import { NOT_BUILT, finishedExploreRun, toolResult } from "./dsl.ts";

const answer = (id: string, output: number): string =>
  JSON.stringify({
    type: "assistant",
    message: { id, usage: { input_tokens: 3, output_tokens: output, cache_read_input_tokens: 5 } },
  });

const result = (usage: Record<string, unknown>, dollars: number): string =>
  JSON.stringify({ type: "result", total_cost_usd: dollars, usage });

test("the tokens and cost claude reports at the end are in the summary", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(answer("m1", 4), result({ input_tokens: 3, output_tokens: 40 }, 0.01));
  assert.equal(run.keep().result, "kept");
  assert.deepEqual(run.keptSummary().tokens, {
    input: 3,
    output: 40,
    cache_read: 0,
    cache_creation: 0,
  });
  assert.equal(run.keptSummary().cost_usd, 0.01);
});

test("without a final report, each message's tokens count once", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(answer("m1", 4), answer("m1", 9), answer("m2", 1));
  assert.equal(run.keep().result, "kept");
  assert.deepEqual(run.keptSummary().tokens, {
    input: 6,
    output: 10,
    cache_read: 10,
    cache_creation: 0,
  });
  assert.equal(run.keptSummary().cost_usd, undefined);
});

test("invalid token or cost figures are left out, and the run is kept", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(result({ input_tokens: -3, output_tokens: 40 }, -1));
  assert.equal(run.keep().result, "kept");
  assert.equal(run.keptSummary().tokens, undefined);
  assert.equal(run.keptSummary().cost_usd, undefined);
});

test("an empty transcript is kept empty", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript();
  assert.equal(run.keep().result, "kept");
  assert.equal(run.keptTranscript(), "");
});

test("the second copy of a tool result and thinking signatures are dropped", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  const kept = toolResult("file body");
  const thinking = { type: "thinking", thinking: "", signature: "EqQBCkYIBxgCKkB" };
  const text = { type: "text", text: "Done" };
  run.recordTranscript(
    JSON.stringify({ ...JSON.parse(kept), tool_use_result: { content: "file body" } }),
    JSON.stringify({ type: "assistant", message: { content: [thinking, text] } }),
  );
  assert.equal(run.keep().result, "kept");
  const [user = "", assistant = ""] = run.keptTranscript().split("\n");
  assert.deepEqual(JSON.parse(user), JSON.parse(kept));
  assert.deepEqual(JSON.parse(assistant).message.content, [
    { type: "thinking", thinking: "" },
    text,
  ]);
});

test("a transcript line cut off mid-way is kept as it is", NOT_BUILT, (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(toolResult("a file"), '{"type":"assis');
  assert.equal(run.keep().result, "kept");
  assert.equal(run.keptTranscript(), `${toolResult("a file")}\n{"type":"assis`);
});
