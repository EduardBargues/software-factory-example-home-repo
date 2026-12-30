import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { SECRETS_REDACTED, SESSION_WITH_SECRETS, USAGE_IN_SESSIONS } from "../fakes/session.ts";
import { report } from "./dsl.ts";
import { DRY_RUN, review } from "./run-dsl.ts";

test("a kept transcript is trimmed, with its secrets redacted", async (t) => {
  const { transcript, logged } = await review(t, { session: SESSION_WITH_SECRETS });
  assert.equal(transcript, SECRETS_REDACTED);
  assert.ok(!logged.some((line) => line.includes("transcript not kept")), logged.join("\n"));
});

for (const [what, session, usage] of USAGE_IN_SESSIONS) {
  test(`a run summary takes its token figures and cost from ${what}`, async (t) => {
    const { summary } = await review(t, { session });
    const { tokens, cost_usd } = summary ?? {};
    assert.deepEqual(JSON.parse(JSON.stringify({ tokens, cost_usd })), usage);
  });
}

test("a run whose session can't be read is recorded without its transcript, and says so", async (t) => {
  const { run, summary, transcript, logged } = await review(t, {
    agent: ({ shop, answer }) => ({
      ...answer(report()),
      sessionFile: join(dirname(shop.checkout), "gone.jsonl"),
    }),
  });
  assert.equal(run.result, "reviewed");
  assert.partialDeepStrictEqual(summary, { outcome: "review-ready" });
  assert.equal(transcript, undefined);
  assert.ok(
    logged.some((line) =>
      line.startsWith("[review] transcript not kept: could not read the session (ENOENT"),
    ),
    logged.join("\n"),
  );
});

test("a run summary that would be invalid is not written, and the run says so", async (t) => {
  const { summary, logged } = await review(t, { request: { ...DRY_RUN, repo: "shop" } });
  assert.equal(summary, undefined);
  assert.ok(
    logged.some((line) => line.startsWith("[review] run summary is INVALID, not written:")),
    logged.join("\n"),
  );
});
