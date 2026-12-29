import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPLORE, IMPLEMENT, aPoller, assertStopped, startsOf } from "./dsl.ts";

test("--once starts one task and ends", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.ticket(4, EXPLORE);
  assert.deepEqual(await poller.run("--once"), { result: "finished" });
  assert.deepEqual(startsOf(poller), ["explore 3"]);
  assert.deepEqual(poller.printed, [
    "0 PRs to review · 0 to implement · 2 to explore",
    'explore issue #3 "Ticket 3" …',
  ]);
  assert.deepEqual(poller.waits, []);
});

test("--once with nothing to do ends", async (t) => {
  const poller = aPoller(t);
  assert.deepEqual(await poller.run("--once"), { result: "finished" });
  assert.deepEqual(poller.waits, []);
});

test("--once fails when its task fails", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.taskFails(3, "exited with code 1");
  assertStopped(poller, await poller.run("--once"), "failed", "explore #3", "exited with code 1");
});

test("--once fails when github does", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.github.outage = { status: 503, message: "Service Unavailable" };
  assertStopped(poller, await poller.run("--once"), "failed", "Service Unavailable");
  assert.deepEqual(poller.started, []);
});

const UNREADABLE: Record<string, [status: number, error: string]> = {
  "an error": [502, "Bad Gateway"],
  "something that isn't a list": [200, "unreadable"],
};

for (const [answer, [status, error]] of Object.entries(UNREADABLE)) {
  test(`--once fails when a ticket's blockers come back as ${answer}`, async (t) => {
    const poller = aPoller(t);
    poller.ticket(10, IMPLEMENT);
    poller.github.blockersAnswers.set(10, () =>
      Response.json({ message: "Bad Gateway" }, { status }),
    );
    assertStopped(poller, await poller.run("--once"), "failed", "blockers of #10", error);
    assert.deepEqual(poller.started, []);
  });
}

test("--dry-run prints the plan and ends, without a credential", async (t) => {
  const poller = aPoller(t);
  poller.dependencies.claudeCredentials = {};
  poller.pull(79, { draft: false });
  poller.pull(81, { branch: "sandcastle-implement/issue-8", labels: [] });
  poller.ticket(7, IMPLEMENT);
  poller.ticket(8, IMPLEMENT);
  poller.ticket(3, EXPLORE);
  poller.ticket(4, [...EXPLORE, "verdict:blocked"]);
  assert.deepEqual(await poller.run("--dry-run"), { result: "finished" });
  assert.deepEqual(poller.printed, [
    "0 PRs to review · 1 to implement · 1 to explore",
    "  excluded review #79 — already ready (reviewed)",
    "  excluded implement #8 — open PR exists",
    "  excluded explore #4 — has verdict:*",
    '  1. implement #7 "Ticket 7"',
    '  2. explore #3 "Ticket 3"',
    "WOULD RUN implement #7",
  ]);
  assert.deepEqual(poller.started, []);
  assert.deepEqual(poller.waits, []);
});
