import { test } from "node:test";
import assert from "node:assert/strict";
import { aPoller, assertPrinted, startsOf } from "./dsl.ts";

const EXPLORE = ["sf:local", "agent:explore"];
const IMPLEMENT = ["sf:local", "agent:implement"];

test("with nothing to do it says so, waits a minute and looks again", async (t) => {
  const poller = aPoller(t);
  assert.equal(await poller.watch(), "waiting");
  assertPrinted(poller, "0 PRs to review · 0 to implement · 0 to explore");
  assert.deepEqual(poller.waits, [60]);
  poller.ticket(3, EXPLORE);
  assert.equal(await poller.lookAgain(), "waiting");
  assertPrinted(poller, "0 PRs to review · 0 to implement · 1 to explore");
  assert.deepEqual(startsOf(poller), ["explore 3"]);
});

test("it waits as long as --interval says", async (t) => {
  const poller = aPoller(t);
  assert.equal(await poller.watch("--interval", "5"), "waiting");
  assert.deepEqual(poller.waits, [5]);
});

test("when a task ends it looks for the next one without waiting", async (t) => {
  const poller = aPoller(t);
  const ticket = poller.ticket(3, EXPLORE);
  poller.duringTask(3, () => {
    assert.deepEqual(poller.waits, []);
    ticket.labels = [...IMPLEMENT, "agent:explore", "verdict:easy-call"];
  });
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(startsOf(poller), ["explore 3", "implement 3"]);
  assert.deepEqual(poller.waits, [60]);
});

test("a task that fails is not started again, and the next one is", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.ticket(4, EXPLORE);
  poller.taskFails(3, "exited with code 1");
  assert.equal(await poller.watch(), "waiting");
  assert.equal(await poller.lookAgain(), "waiting");
  assert.deepEqual(startsOf(poller), ["explore 3", "explore 4"]);
  assertPrinted(poller, "explore #3", "exited with code 1");
});

test("when github drops one request, it is sent again", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.github.failures = ["timeout"];
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(startsOf(poller), ["explore 3"]);
});

test("while github is down it starts nothing, and tries again later", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.github.outage = { status: 503, message: "Service Unavailable" };
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, []);
  assertPrinted(poller, "Service Unavailable");
  assert.deepEqual(poller.waits, [60]);
  poller.github.outage = undefined;
  assert.equal(await poller.lookAgain(), "waiting");
  assert.deepEqual(startsOf(poller), ["explore 3"]);
});

const UNREADABLE: Record<string, [answer: () => Response, printed: string]> = {
  "an error": [() => Response.json({ message: "Bad Gateway" }, { status: 502 }), "Bad Gateway"],
  "a web page": [
    () => new Response("<html></html>", { headers: { "content-type": "text/html" } }),
    "unreadable",
  ],
  "something that isn't a list": [() => Response.json({}), "unreadable"],
};

for (const [answer, [blockers, printed]] of Object.entries(UNREADABLE)) {
  test(`when a ticket's blockers come back as ${answer}, nothing starts`, async (t) => {
    const poller = aPoller(t);
    poller.ticket(10, IMPLEMENT);
    poller.ticket(11, EXPLORE);
    poller.blockersAnswerWith(blockers);
    assert.equal(await poller.watch(), "waiting");
    assert.deepEqual(poller.started, []);
    assertPrinted(poller, "#10", printed);
  });
}
