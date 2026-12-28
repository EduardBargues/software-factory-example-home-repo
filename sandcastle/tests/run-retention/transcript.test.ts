import { test } from "node:test";
import assert from "node:assert/strict";
import { finishedExploreRun, toolResult } from "./dsl.ts";

const answer = (id: string, output: number): string =>
  JSON.stringify({
    type: "assistant",
    message: { id, usage: { input_tokens: 3, output_tokens: output, cache_read_input_tokens: 5 } },
  });

const result = (usage: Record<string, unknown>, dollars: number): string =>
  JSON.stringify({ type: "result", total_cost_usd: dollars, usage });

test("the tokens and cost claude reports at the end are in the summary", (t) => {
  const run = finishedExploreRun(t);
  const final = {
    input_tokens: 3,
    output_tokens: 40,
    cache_read_input_tokens: 5,
    cache_creation_input_tokens: 7,
  };
  run.recordTranscript(answer("m1", 4), result({ input_tokens: 1 }, 0.5), result(final, 0.01));
  assert.equal(run.keep().result, "kept");
  assert.deepEqual(run.keptSummary().tokens, {
    input: 3,
    output: 40,
    cache_read: 5,
    cache_creation: 7,
  });
  assert.equal(run.keptSummary().cost_usd, 0.01);
});

test("without a final report, each message's tokens count once", (t) => {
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

for (const [figure, transcript] of [
  ["negative token count", result({ input_tokens: -3 }, 0.01)],
  ["fractional token count", result({ cache_read_input_tokens: 1.5 }, 0.01)],
  ["token count sent as text", result({ output_tokens: "40" }, 0.01)],
  ["token count in one message", [answer("m1", 4), answer("m2", -1)].join("\n")],
  ["negative cost", result({ input_tokens: 3 }, -1)],
  ["endless cost", result({ input_tokens: 3 }, 1).replace(":1,", ":1e999,")],
] as const) {
  test(`an invalid figure (${figure}) leaves out tokens and cost, and the run is kept`, (t) => {
    const run = finishedExploreRun(t);
    run.recordTranscript(transcript);
    assert.equal(run.keep().result, "kept");
    assert.equal(run.keptSummary().tokens, undefined);
    assert.equal(run.keptSummary().cost_usd, undefined);
  });
}

test("an empty transcript is kept empty", (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript();
  assert.equal(run.keep().result, "kept");
  assert.equal(run.keptTranscript(), "");
});

test("the second copy of a tool result and thinking signatures are dropped", (t) => {
  const run = finishedExploreRun(t);
  const kept = toolResult("file body");
  const thinking = { type: "thinking", thinking: "", signature: "EqQBCkYIBxgCKkB" };
  const text = { type: "text", text: "Done" };
  run.recordTranscript(
    JSON.stringify({
      ...JSON.parse(kept),
      tool_use_result: { content: "file body" },
      toolUseResult: {},
    }),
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

test("a transcript line cut off mid-way is kept as it is", (t) => {
  const run = finishedExploreRun(t);
  run.recordTranscript(toolResult("a file"), '{"type":"assis');
  assert.equal(run.keep().result, "kept");
  assert.equal(run.keptTranscript(), `${toolResult("a file")}\n{"type":"assis`);
});
