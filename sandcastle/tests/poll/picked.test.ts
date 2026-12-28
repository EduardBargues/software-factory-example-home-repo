import { test } from "node:test";
import assert from "node:assert/strict";
import { NOT_BUILT, REPO, aPoller, assertPrinted, startsOf } from "./dsl.ts";

const EXPLORE = ["sf:local", "agent:explore"];
const IMPLEMENT = ["sf:local", "agent:implement"];

test("a draft PR waiting for review gets a review", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.pull(80);
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, [{ task: "review", repo: REPO, number: 80 }]);
});

test("a ticket waiting to be implemented gets an implement", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(7, IMPLEMENT);
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, [{ task: "implement", repo: REPO, number: 7 }]);
});

test("a ticket waiting to be explored gets an explore", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, [{ task: "explore", repo: REPO, number: 3 }]);
});

test(
  "reviews go first, then implements, then explores, each oldest first",
  NOT_BUILT,
  async (t) => {
    const poller = aPoller(t);
    poller.ticket(3, EXPLORE);
    poller.ticket(12, IMPLEMENT);
    poller.ticket(7, IMPLEMENT);
    poller.pull(90);
    poller.pull(80);
    assert.equal(await poller.watch(), "waiting");
    assert.deepEqual(startsOf(poller), [
      "review 80",
      "review 90",
      "implement 7",
      "implement 12",
      "explore 3",
    ]);
  },
);

test("work without both labels, or closed, is left alone", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(1, ["agent:explore"]);
  poller.ticket(2, ["sf:local"]);
  poller.ticket(3, IMPLEMENT, { state: "closed" });
  poller.pull(80, { labels: ["agent:review"] });
  poller.pull(81, { labels: ["sf:local"] });
  poller.pull(82, { state: "closed" });
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, []);
});

test("a PR that is no longer a draft is not reviewed again", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.pull(80, { draft: false });
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, []);
});

test("a ticket whose PR is open is not implemented again", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(76, IMPLEMENT);
  poller.ticket(77, IMPLEMENT);
  poller.pull(80, { branch: "sandcastle-implement/issue-76", labels: [] });
  poller.pull(81, { branch: "sandcastle-implement/issue-77", labels: [], state: "closed" });
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(startsOf(poller), ["implement 77"]);
});

test("a ticket with a verdict is not explored again", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(1, [...EXPLORE, "verdict:needs-a-human"]);
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, []);
});

test("a PR with a ticket's label is left alone", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(80, IMPLEMENT, { isPullRequest: true });
  poller.ticket(81, EXPLORE, { isPullRequest: true });
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(poller.started, []);
});

test("a blocked ticket is skipped, saying so, and the next one starts", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(9, []);
  poller.ticket(10, IMPLEMENT, { blockers: [{ repo: REPO, number: 9 }] });
  poller.ticket(11, EXPLORE);
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(startsOf(poller), ["explore 11"]);
  assertPrinted(poller, "implement #10", '"Ticket 10"', "blocked by 1 open");
});

test("a ticket whose blockers are all closed starts", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(9, [], { state: "closed" });
  poller.ticket(10, IMPLEMENT, { blockers: [{ repo: REPO, number: 9 }] });
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(startsOf(poller), ["implement 10"]);
});

test("work beyond GitHub's first page is seen", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  for (let number = 1; number <= 100; number++) {
    poller.ticket(number, [...IMPLEMENT, "agent:explore", "verdict:easy-call"]);
    poller.pull(1000 + number, { branch: `sandcastle-implement/issue-${number}`, labels: [] });
  }
  poller.ticket(101, IMPLEMENT);
  poller.ticket(102, EXPLORE);
  poller.ticket(103, IMPLEMENT);
  poller.pull(1103, { branch: "sandcastle-implement/issue-103", labels: [] });
  poller.pull(1104);
  assert.equal(await poller.watch(), "waiting");
  assert.deepEqual(startsOf(poller), ["review 1104", "implement 101", "explore 102"]);
});
