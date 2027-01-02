import { test } from "node:test";
import assert from "node:assert/strict";
import { stage } from "./staging-dsl.ts";
import type { Cycle } from "./staging-dsl.ts";

const EVERY_ANSWER = [
  "PR #9",
  "the open retro issues",
  "the timeline of PR #9",
  "the review comments of PR #9",
  "ticket #7",
  "the timeline of ticket #7",
  "the kept runs",
  "the review runs",
  "the diff of PR #9",
];

const unreadable = (reason: string): object => ({
  staging: { kind: "unreadable", reason },
  files: undefined,
});

for (const answer of EVERY_ANSWER) {
  test(`staging stops when GitHub doesn't answer with ${answer}`, async (t) => {
    const change = (cycle: Cycle): void => {
      cycle.broken = { answer, how: "timeout" };
    };
    const staged = await stage(t, change, { willPost: true });
    assert.deepEqual(staged, unreadable(`can't read ${answer}: 504 Gateway Timeout`));
  });

  test(`staging stops when GitHub cuts off ${answer}`, async (t) => {
    const change = (cycle: Cycle): void => {
      cycle.broken = { answer, how: "cut-off" };
    };
    const staged = await stage(t, change, { willPost: true });
    assert.deepEqual(staged, unreadable(`can't read ${answer}: GitHub's answer is unreadable`));
  });
}

test("staging stops when GitHub's answer has an unexpected shape, saying where", async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.broken = { answer: "the timeline of ticket #7", how: "misshapen" };
  });
  const reason = "can't read the timeline of ticket #7: GitHub's answer is unreadable at 0.event";
  assert.deepEqual(staged, unreadable(reason));
});

test("staging stops when the token can't see the repo, giving GitHub's reason", async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.isHidden = true;
  });
  const reason = "can't read PR #9: Could not resolve to a Repository with the name 'acme/shop'.";
  assert.deepEqual(staged, unreadable(reason));
});

test("staging stops when GitHub refuses a query, without asking again", async (t) => {
  const staged = await stage(t, (cycle) => {
    const message = "Resource not accessible by integration";
    cycle.refusesNextQuery = { type: "FORBIDDEN", path: ["repository", "pullRequest"], message };
  });
  assert.deepEqual(staged, unreadable("can't read PR #9: Resource not accessible by integration"));
});

test("staging stops when GitHub finds nothing without saying where, giving its reason", async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.refusesNextQuery = { type: "NOT_FOUND", message: "Could not resolve to a node" };
  });
  assert.deepEqual(staged, unreadable("can't read PR #9: Could not resolve to a node"));
});
