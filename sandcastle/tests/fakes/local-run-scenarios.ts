import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  SESSIONS_WITH_PART_OF_A_KEY,
  SESSION_WITH_SECRETS,
  SESSION_WITH_WHOLE_KEYS,
  SECRETS_REDACTED,
  WHOLE_KEYS_REDACTED,
  keyMarker,
  toolResult,
} from "./session.ts";

export type RecordedRun = {
  succeeded: boolean;
  summary: Record<string, unknown> | undefined;
  transcript: string | undefined;
  logged: string[];
};

export type RunWithSession = (
  t: TestContext,
  setup: { session?: string; whileItRuns?: () => void; sessionFile?: "gone" | "none" },
) => Promise<RecordedRun>;

const lines = (...entries: object[]): string =>
  entries.map((entry) => JSON.stringify(entry)).join("\n");

const assistant = (id: unknown, usage: unknown) => ({ type: "assistant", message: { id, usage } });

const FINAL_USAGE = {
  input_tokens: 3,
  output_tokens: 40,
  cache_read_input_tokens: 5,
  cache_creation_input_tokens: 7,
};

const FIGURES = [
  [
    "the last figures claude reports at the end win",
    lines(
      assistant("m1", { input_tokens: 100 }),
      { type: "user", costUSD: 9 },
      { type: "result", usage: { input_tokens: 1 }, total_cost_usd: 0.5 },
      { type: "result", usage: FINAL_USAGE, total_cost_usd: 0.25 },
      { type: "result", usage: null, total_cost_usd: "free" },
      { type: "user", usage: { input_tokens: 1 }, total_cost_usd: 7 },
    ),
    { input: 3, output: 40, cache_read: 5, cache_creation: 7 },
    0.25,
  ],
  [
    "without final figures, each message counts once and costs add up",
    `${lines(
      { ...assistant("m1", { input_tokens: 5, output_tokens: 1 }), costUSD: 0.25 },
      { ...assistant("m1", { input_tokens: 5, output_tokens: 7 }), costUSD: 0.5 },
      assistant("m2", { input_tokens: 3, cache_read_input_tokens: 2 }),
    )}\nnot json\n[]`,
    { input: 8, output: 7, cache_read: 2, cache_creation: 0 },
    0.75,
  ],
  [
    "only figures of claude's own messages count",
    lines(
      { type: "user", message: { id: "u1", usage: { input_tokens: 100 } } },
      assistant(7, { input_tokens: 100 }),
      assistant("m0", null),
      { type: "assistant" },
      { ...assistant("m1", { input_tokens: "40", output_tokens: 4 }), costUSD: "free" },
    ),
    { input: 0, output: 4, cache_read: 0, cache_creation: 0 },
    undefined,
  ],
  ["a session without figures leaves them out", toolResult("a file"), undefined, undefined],
  [
    "a run that used and cost nothing says so",
    lines({ type: "result", usage: { input_tokens: 0 }, total_cost_usd: 0 }),
    { input: 0, output: 0, cache_read: 0, cache_creation: 0 },
    0,
  ],
] as const;

const IMPOSSIBLE_FIGURES = [
  ["negative token count", { usage: { input_tokens: -3 } }, "tokens.input"],
  ["fractional token count", { usage: { cache_read_input_tokens: 1.5 } }, "tokens.cache_read"],
  ["negative cost", { total_cost_usd: -1 }, "cost_usd"],
] as const;

const UNEXPECTED_SHAPES = [
  "null",
  '{"type":"assis',
  lines({ type: "user", message: "plain" }),
  lines({
    type: "assistant",
    message: { content: ["plain", null, { type: "tool_use", signature: "of the call" }] },
  }),
].join("\n");

export function testLocalRunRecord(task: string, run: RunWithSession): void {
  for (const [what, session, tokens, dollars] of FIGURES) {
    test(`the run summary holds the session's tokens and cost: ${what}`, async (t) => {
      const { summary } = await run(t, { session });
      assert.ok(summary);
      assert.deepEqual(summary.tokens, tokens);
      assert.equal(summary.cost_usd, dollars);
    });
  }

  for (const [what, figures, place] of IMPOSSIBLE_FIGURES) {
    test(`a run whose session holds a ${what} isn't recorded, and says why`, async (t) => {
      const session = lines({ type: "result", ...figures });
      const { summary, transcript, logged } = await run(t, { session });
      assert.deepEqual([summary, transcript], [undefined, undefined]);
      const start = `[${task}] run summary is INVALID, not written:\n  ${place}: `;
      assert.ok(
        logged.some((line) => line.startsWith(start)),
        logged.join("\n"),
      );
    });
  }

  test("the run summary says when the run started and how long it took", async (t) => {
    const start = Date.parse("2026-12-23T00:00:00Z");
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const whileItRuns = () => t.mock.timers.setTime(start + 60_000);
    const { summary } = await run(t, { whileItRuns });
    assert.equal(summary?.started_at, "2026-12-23T00:00:00.000Z");
    assert.equal(summary?.duration_ms, 60_000);
  });

  test("a clock that goes back during a run gives it no negative duration", async (t) => {
    const start = Date.parse("2026-12-23T00:00:00Z");
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const { summary } = await run(t, { whileItRuns: () => t.mock.timers.setTime(start - 1000) });
    assert.equal(summary?.duration_ms, 0);
  });

  test("a transcript is kept with its secrets redacted, and nothing else", async (t) => {
    const { transcript } = await run(t, { session: SESSION_WITH_SECRETS });
    assert.equal(transcript, SECRETS_REDACTED);
  });

  test("a transcript drops second copies of tool results and thinking signatures", async (t) => {
    const thinking = { type: "thinking", thinking: "", signature: "EqQBCkYIBxgCKkB" };
    const text = { type: "text", text: "Done" };
    const { transcript } = await run(t, {
      session: lines(
        { type: "user", tool_use_result: { stdout: "a" }, toolUseResult: { stdout: "a" } },
        { type: "assistant", message: { id: "m1", content: [thinking, text] } },
      ),
    });
    assert.equal(
      transcript,
      lines(
        { type: "user" },
        {
          type: "assistant",
          message: { id: "m1", content: [{ type: "thinking", thinking: "" }, text] },
        },
      ),
    );
  });

  test("transcript lines of an unexpected shape are kept as they are", async (t) => {
    const { transcript } = await run(t, { session: UNEXPECTED_SHAPES });
    assert.equal(transcript, UNEXPECTED_SHAPES);
  });

  for (const [part, session, reason] of SESSIONS_WITH_PART_OF_A_KEY) {
    test(`a transcript that holds ${part} is not kept, and the run says why`, async (t) => {
      const { succeeded, summary, transcript, logged } = await run(t, { session });
      assert.ok(succeeded && summary);
      assert.equal(transcript, undefined);
      assert.doesNotMatch(JSON.stringify(summary), /MIIfake|PRIVATE/);
      assert.ok(
        logged.includes(`[${task}] transcript not kept: it holds ${reason}`),
        logged.join("\n"),
      );
    });
  }

  test("a transcript that holds whole private keys in one line is kept with the keys redacted", async (t) => {
    const { transcript, logged } = await run(t, { session: SESSION_WITH_WHOLE_KEYS });
    assert.equal(transcript, WHOLE_KEYS_REDACTED);
    assert.ok(!logged.some((line) => line.includes("transcript not kept")), logged.join("\n"));
  });

  test("a transcript with thousands of key beginnings in one line is refused without a stall", async (t) => {
    const session = toolResult(keyMarker("BEGIN").repeat(100_000));
    const started = performance.now();
    const { summary, transcript } = await run(t, { session });
    assert.ok(summary);
    assert.equal(transcript, undefined);
    assert.ok(performance.now() - started < 5000);
  });

  for (const [sessionFile, reason] of [
    ["none", "the run captured no session"],
    ["gone", "could not read the session (ENOENT: "],
  ] as const) {
    test(`a run whose session is ${sessionFile} is recorded without its transcript`, async (t) => {
      const { succeeded, summary, transcript, logged } = await run(t, { sessionFile });
      assert.ok(succeeded && summary);
      assert.deepEqual([summary.tokens, summary.cost_usd], [undefined, undefined]);
      assert.equal(transcript, undefined);
      assert.ok(
        logged.some((line) => line.startsWith(`[${task}] transcript not kept: ${reason}`)),
        logged.join("\n"),
      );
    });
  }
}
