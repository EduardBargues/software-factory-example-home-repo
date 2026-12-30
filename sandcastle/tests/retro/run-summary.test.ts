import { test } from "node:test";
import assert from "node:assert/strict";
import { SECRETS_REDACTED, SESSION_WITH_SECRETS, USAGE_IN_SESSIONS } from "../fakes/session.ts";
import { DRY_RUN, reporting, retro } from "./run-dsl.ts";

test("a kept transcript is trimmed, with its secrets redacted", async (t) => {
  const { transcript, logged } = await retro(t, { session: SESSION_WITH_SECRETS });
  assert.equal(transcript, SECRETS_REDACTED);
  assert.ok(!logged.some((line) => line.includes("transcript not kept")), logged.join("\n"));
});

for (const [what, session, usage] of USAGE_IN_SESSIONS) {
  test(`a run summary takes its token figures and cost from ${what}`, async (t) => {
    const { summary } = await retro(t, { session });
    const { tokens, cost_usd } = summary ?? {};
    assert.deepEqual(JSON.parse(JSON.stringify({ tokens, cost_usd })), usage);
  });
}

test("a run whose session can't be read says so", async (t) => {
  const { logged } = await retro(t, {
    agentAnswers: () => ({ output: reporting("Nothing."), sessionFile: "/no/such/session.jsonl" }),
  });
  assert.ok(
    logged.some((line) =>
      line.startsWith("[retro] transcript not kept: could not read the session (ENOENT"),
    ),
    logged.join("\n"),
  );
});

test("a run summary that would be invalid is not written, and the run says so", async (t) => {
  const { summary, logged } = await retro(t, { request: { ...DRY_RUN, repo: "shop" } });
  assert.equal(summary, undefined);
  assert.ok(
    logged.some((line) => line.startsWith("[retro] run summary is INVALID, not written:")),
    logged.join("\n"),
  );
});
