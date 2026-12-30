import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { SECRETS_REDACTED, SESSION_WITH_SECRETS, USAGE_IN_SESSIONS } from "../fakes/session.ts";
import { explore, reporting } from "./run-dsl.ts";

test("a kept transcript is trimmed, with its secrets redacted", async (t) => {
  const { transcript, logged } = await explore(t, { session: SESSION_WITH_SECRETS });
  assert.equal(transcript, SECRETS_REDACTED);
  assert.ok(!logged.some((line) => line.includes("transcript not kept")), logged.join("\n"));
});

for (const [what, session, usage] of USAGE_IN_SESSIONS) {
  test(`a run summary takes its token figures and cost from ${what}`, async (t) => {
    const { summary } = await explore(t, { session });
    const { tokens, cost_usd } = summary ?? {};
    assert.deepEqual(JSON.parse(JSON.stringify({ tokens, cost_usd })), usage);
  });
}

test("a run whose session can't be read is recorded without its transcript, and says so", async (t) => {
  const { run, summary, transcript, logged } = await explore(t, {
    agentAnswers: ({ root }) => ({ output: reporting(), sessionFile: join(root, "gone.jsonl") }),
  });
  assert.equal(run.result, "explored");
  assert.partialDeepStrictEqual(summary, { outcome: "verdict" });
  assert.equal(transcript, undefined);
  assert.ok(
    logged.some((line) =>
      line.startsWith("[explore] transcript not kept: could not read the session (ENOENT"),
    ),
    logged.join("\n"),
  );
});
