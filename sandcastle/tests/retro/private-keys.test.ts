import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SESSIONS_WITH_PART_OF_A_KEY,
  SESSION_WITH_A_WHOLE_KEY,
  WHOLE_KEY_REDACTED,
  assertOnlyTheSummaryIsKept,
} from "../fakes/session.ts";
import { retro } from "./run-dsl.ts";

for (const [part, session, reason] of SESSIONS_WITH_PART_OF_A_KEY) {
  test(`a transcript that holds ${part} is not kept, and the run says why`, async (t) => {
    const { root, run, logged } = await retro(t, { session });
    assert.equal(run.kind, "printed");
    assertOnlyTheSummaryIsKept(root);
    assert.ok(
      logged.includes(`[retro] transcript not kept: it holds ${reason}`),
      logged.join("\n"),
    );
  });
}

test("a transcript that holds a whole private key in one line is kept with the key redacted", async (t) => {
  const { transcript, logged } = await retro(t, { session: SESSION_WITH_A_WHOLE_KEY });
  assert.equal(transcript, WHOLE_KEY_REDACTED);
  assert.ok(!logged.some((line) => line.includes("transcript not kept")), logged.join("\n"));
});
