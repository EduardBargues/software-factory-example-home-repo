import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { SECRETS_REDACTED, SESSION_WITH_SECRETS, USAGE_IN_SESSIONS } from "../fakes/session.ts";
import { DRY_RUN, NOW, cloneOf, explore, exploreIn, newWorkspace, reporting } from "./run-dsl.ts";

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

test("a run summary and its transcript are named after the ticket and the start, even in an existing folder", async (t) => {
  const { root } = await explore(t, {
    change: ({ root }) => mkdirSync(join(root, ".sandcastle", "logs")),
  });
  const stem = "run-explore-12-2026-12-23T00-00-00-000Z";
  assert.deepEqual(readdirSync(join(root, ".sandcastle", "logs")).sort(), [
    `${stem}.json`,
    `${stem}.jsonl`,
  ]);
});

test("a run summary counts the run's time from its start to its end", async (t) => {
  let calls = 0;
  const clock = () => new Date(Date.parse(NOW) + (calls++ === 0 ? 0 : 1500));
  const { summary } = await explore(t, { clock });
  assert.partialDeepStrictEqual(summary, {
    started_at: "2026-12-23T00:00:00.000Z",
    duration_ms: 1500,
  });
});

test("a run with no session says that its transcript is not kept", async (t) => {
  const { summary, transcript, logged } = await explore(t, {
    agentAnswers: () => ({ output: reporting(), sessionFile: null }),
  });
  assert.partialDeepStrictEqual(summary, { outcome: "verdict" });
  assert.equal(transcript, undefined);
  assert.ok(
    logged.includes("[explore] transcript not kept: the run captured no session"),
    logged.join("\n"),
  );
});

test("a run summary keeps the first 300 characters of a long failure", async (t) => {
  const reason = "x".repeat(400);
  const { summary } = await explore(t, {
    agentAnswers: () => {
      throw new Error(reason);
    },
  });
  assert.partialDeepStrictEqual(summary, {
    outcome: "failure",
    detail: `the agent failed: ${reason}`.slice(0, 300),
  });
});

test("a run that crashes is recorded as a failure with its exit code", async (t) => {
  const workspace = newWorkspace(t);
  const crash = new Error("the terminal is gone");
  await assert.rejects(
    exploreIn(t, workspace, {
      print: () => {
        throw crash;
      },
    }),
    crash,
  );
  const logs = join(workspace.root, ".sandcastle", "logs");
  const [file = ""] = readdirSync(logs).filter((name) => name.endsWith(".json"));
  assert.partialDeepStrictEqual(JSON.parse(readFileSync(join(logs, file), "utf8")), {
    outcome: "failure",
    detail: "exited with code 1",
    posted: false,
  });
});

for (const repo of ["a cme/shop", "acme/sh op"]) {
  test(`a run in a repo named ${repo} has no summary, and says why`, async (t) => {
    const { summary, logged } = await explore(t, {
      request: { ...DRY_RUN, repo: null },
      change: (workspace) => cloneOf(workspace, repo),
    });
    assert.equal(summary, undefined);
    assert.ok(
      logged.includes("[explore] run summary is INVALID, not written:\n  repo: must be owner/name"),
      logged.join("\n"),
    );
  });
}

test("a run summary with negative figures is not written, and lists each error", async (t) => {
  const { summary, logged } = await explore(t, {
    session: [
      '{"costUSD":-1}',
      '{"type":"assistant","message":{"id":"a","usage":{"input_tokens":-1}}}',
    ].join("\n"),
  });
  assert.equal(summary, undefined);
  assert.ok(
    logged.includes(
      "[explore] run summary is INVALID, not written:\n  tokens.input: Too small: expected number to be >=0\n  cost_usd: Too small: expected number to be >=0",
    ),
    logged.join("\n"),
  );
});
