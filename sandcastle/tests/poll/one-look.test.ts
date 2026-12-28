import { test } from "node:test";
import assert from "node:assert/strict";
import { aPoller, assertPrinted, assertStopped, startsOf } from "./dsl.ts";

const EXPLORE = ["sf:local", "agent:explore"];
const IMPLEMENT = ["sf:local", "agent:implement"];

test("--once starts one task and ends", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.ticket(4, EXPLORE);
  assert.deepEqual(await poller.run("--once"), { result: "finished" });
  assert.deepEqual(startsOf(poller), ["explore 3"]);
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

const UNREADABLE = { "an error": 502, "something that isn't a list": 200 };

for (const [answer, status] of Object.entries(UNREADABLE)) {
  test(`--once fails when a ticket's blockers come back as ${answer}`, async (t) => {
    const poller = aPoller(t);
    poller.ticket(10, IMPLEMENT);
    poller.blockersAnswerWith(() => Response.json({}, { status }));
    assertStopped(poller, await poller.run("--once"), "failed", "blockers of #10");
    assert.deepEqual(poller.started, []);
  });
}

test("--dry-run prints the plan and ends, without a credential", async (t) => {
  const poller = aPoller(t);
  poller.dependencies.claudeCredentials = {};
  poller.pull(79, { draft: false });
  poller.ticket(7, IMPLEMENT);
  poller.ticket(3, EXPLORE);
  assert.deepEqual(await poller.run("--dry-run"), { result: "finished" });
  assertPrinted(poller, "review #79", "already ready");
  assertPrinted(poller, "1. implement #7");
  assertPrinted(poller, "2. explore #3");
  assertPrinted(poller, "WOULD RUN", "implement #7");
  assert.deepEqual(poller.started, []);
  assert.deepEqual(poller.waits, []);
});
