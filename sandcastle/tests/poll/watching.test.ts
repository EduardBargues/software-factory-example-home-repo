import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPLORE, IMPLEMENT, aPoller, assertPrinted, startsOf } from "./dsl.ts";

test("with nothing to do it says so, waits a minute and looks again", async (t) => {
  const poller = aPoller(t);
  assert.equal(await poller.watch(), "waiting");
  assert.equal(poller.printed.length, 2);
  assertPrinted(poller, "watching acme/shop", "60s");
  assertPrinted(poller, "0 PRs to review · 0 to implement · 0 to explore");
  assert.deepEqual(poller.waits, [60]);
  poller.pull(80);
  poller.ticket(7, IMPLEMENT);
  poller.ticket(8, IMPLEMENT);
  poller.ticket(3, EXPLORE);
  poller.ticket(4, EXPLORE);
  poller.ticket(5, EXPLORE);
  assert.equal(await poller.lookAgain(), "waiting");
  assertPrinted(poller, "1 PRs to review · 2 to implement · 3 to explore");
  assert.equal(poller.started.length, 6);
});

test("it says which task it starts", async (t) => {
  const poller = aPoller(t);
  poller.pull(80);
  poller.ticket(7, IMPLEMENT);
  poller.ticket(3, EXPLORE);
  assert.equal(await poller.watch(), "waiting");
  assertPrinted(poller, 'review PR #80 "PR 80"');
  assertPrinted(poller, 'implement issue #7 "Ticket 7"');
  assertPrinted(poller, 'explore issue #3 "Ticket 3"');
});

test("it waits as long as --interval says", async (t) => {
  for (const seconds of [1, 90, 86_400]) {
    const poller = aPoller(t);
    assert.equal(await poller.watch("--interval", String(seconds)), "waiting");
    assert.deepEqual(poller.waits, [seconds]);
  }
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

test("a ticket implemented once is implemented again after its PR closes", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, IMPLEMENT);
  const branch = "sandcastle-implement/issue-3";
  let pull: ReturnType<typeof poller.pull> | undefined;
  poller.duringTask(3, () => {
    pull = poller.pull(30, { branch, draft: false });
  });
  assert.equal(await poller.watch(), "waiting");
  assert.equal(await poller.lookAgain(), "waiting");
  assert.deepEqual(startsOf(poller), ["implement 3"]);
  if (pull) pull.state = "closed";
  poller.duringTask(3, () => {});
  assert.equal(await poller.lookAgain(), "waiting");
  assert.deepEqual(startsOf(poller), ["implement 3", "implement 3"]);
});

for (const [answered, asked] of ["the PRs", "the tickets", "the blockers"].entries()) {
  test(`when github drops the request for ${asked}, it is sent again`, async (t) => {
    const poller = aPoller(t);
    poller.ticket(3, EXPLORE);
    poller.github.failures = [...Array(answered).fill(null), "timeout"];
    assert.equal(await poller.watch(), "waiting");
    assert.deepEqual(startsOf(poller), ["explore 3"]);
    assert.deepEqual(poller.waits, [60]);
  });
}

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
    poller.github.blockersAnswers.set(10, blockers);
    assert.equal(await poller.watch(), "waiting");
    assert.deepEqual(poller.started, []);
    assertPrinted(poller, "#10", printed);
  });
}
