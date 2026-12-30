import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SESSIONS_WITH_PART_OF_A_KEY,
  SESSION_WITH_A_WHOLE_KEY,
  WHOLE_KEY_REDACTED,
  assertOnlyTheSummaryIsKept,
  keyMarker,
  toolResult,
} from "../fakes/session.ts";
import { explore } from "./run-dsl.ts";

for (const [part, session, reason] of SESSIONS_WITH_PART_OF_A_KEY) {
  test(`a transcript that holds ${part} is not kept, and the run says why`, async (t) => {
    const { root, run, logged } = await explore(t, { session });
    assert.equal(run.result, "explored");
    assertOnlyTheSummaryIsKept(root);
    assert.ok(
      logged.includes(`[explore] transcript not kept: it holds ${reason}`),
      logged.join("\n"),
    );
  });
}

test("a transcript that holds a whole private key in one line is kept with the key redacted", async (t) => {
  const { transcript, logged } = await explore(t, { session: SESSION_WITH_A_WHOLE_KEY });
  assert.equal(transcript, WHOLE_KEY_REDACTED);
  assert.ok(!logged.some((line) => line.includes("transcript not kept")), logged.join("\n"));
});

test("a transcript with thousands of key beginnings in one line is refused without a stall", async (t) => {
  const session = toolResult(keyMarker("BEGIN").repeat(100_000));
  const started = performance.now();
  const { root } = await explore(t, { session });
  assertOnlyTheSummaryIsKept(root);
  assert.ok(performance.now() - started < 5000);
});
