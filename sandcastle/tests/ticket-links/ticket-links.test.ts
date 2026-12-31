import assert from "node:assert/strict";
import { test } from "node:test";
import { aPrLabelled } from "./dsl.ts";

const ADD = "add part-of-ticket:<N> or closes-ticket:<N>, N an issue of this repo";

test("a PR that closes a ticket passes", async (t) => {
  const pr = aPrLabelled(t, ["closes-ticket:7"]);
  pr.ticket(7);
  assert.deepEqual(await pr.check(), { result: "passed", tickets: [7] });
});

test("a PR part of one ticket and closing another passes", async (t) => {
  const pr = aPrLabelled(t, ["part-of-ticket:7", "agent:review", "closes-ticket:8"]);
  pr.ticket(7);
  pr.ticket(8, { state: "closed" });
  assert.deepEqual(await pr.check(), { result: "passed", tickets: [7, 8] });
});

test("a PR with no ticket label is blocked, saying what to add", async (t) => {
  const pr = aPrLabelled(t, ["agent:review"]);
  assert.deepEqual(await pr.check(), { result: "blocked", reason: `no ticket label: ${ADD}` });
});

for (const label of [
  "closes-ticket:07",
  "closes-ticket:7a",
  "part-of-ticket:",
  "Closes-ticket:7",
]) {
  test(`a malformed ticket label ${label} blocks the PR`, async (t) => {
    const pr = aPrLabelled(t, ["part-of-ticket:7", label]);
    pr.ticket(7);
    assert.deepEqual(await pr.check(), {
      result: "blocked",
      reason: `${label} is malformed: ${ADD}`,
    });
  });
}

for (const [what, number] of [
  ["a PR", 9],
  ["no issue", 11],
] as const) {
  test(`a ticket label naming ${what} blocks the PR`, async (t) => {
    const pr = aPrLabelled(t, ["closes-ticket:7", `part-of-ticket:${number}`]);
    pr.ticket(7);
    assert.deepEqual(await pr.check(), {
      result: "blocked",
      reason: `part-of-ticket:${number} names no issue of acme/shop: ${ADD}`,
    });
  });
}

test("a merged PR closes every ticket it closes, and none it is only part of", async (t) => {
  const pr = aPrLabelled(t, ["closes-ticket:7", "part-of-ticket:8", "closes-ticket:10"]);
  const [seven, eight, ten] = [pr.ticket(7), pr.ticket(8), pr.ticket(10)];
  assert.deepEqual(await pr.close(), { result: "closed", tickets: [7, 10] });
  assert.deepEqual([seven.state, eight.state, ten.state], ["closed", "open", "closed"]);
});

test("a ticket that is already closed, missing or a PR is left alone", async (t) => {
  const pr = aPrLabelled(t, ["closes-ticket:7", "closes-ticket:9", "closes-ticket:11"]);
  pr.ticket(7, { state: "closed" });
  assert.deepEqual(await pr.close(), { result: "closed", tickets: [] });
  assert.deepEqual(pr.github.writes, []);
});

test("a PR closed without merging closes no ticket", async (t) => {
  const pr = aPrLabelled(t, ["closes-ticket:7"], { merged: false });
  const seven = pr.ticket(7);
  assert.deepEqual(await pr.close(), { result: "refused", reason: "not-merged" });
  assert.equal(seven.state, "open");
});
