import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { readMergeStep, runMergeStep } from "../../interface.ts";
import { fakeGithub } from "../fakes/github.ts";
import type { FakePull } from "../fakes/github-repo.ts";

const REPO = "acme/shop";
const HEAD = "a".repeat(40);
const TICKET = { repo: REPO, number: 7, title: "Poll once", body: "Once." };

function aReviewedPr(t: TestContext, change: Partial<FakePull> = {}) {
  const pull: FakePull = {
    number: 9,
    branch: "agent/implement/issue-7",
    state: "open",
    closedAt: null,
    merged: false,
    headCommit: HEAD,
    closes: [TICKET],
    ...change,
  };
  const repository = {
    name: REPO,
    pulls: [pull],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: {},
  };
  const github = fakeGithub(t, [], { repository });
  return {
    github,
    read: (args = [REPO, "9", HEAD, "good-as-is"]) => readMergeStep(args, github.fetch),
  };
}

test("the request is read from the step's arguments", async (t) => {
  const world = aReviewedPr(t);
  assert.deepEqual(await world.read(), {
    pr: { repo: REPO, number: 9 },
    head: HEAD,
    verdict: "good-as-is",
    ticket: { repo: REPO, number: 7 },
  });
});

test("wrong arguments refuse the step", async (t) => {
  const world = aReviewedPr(t);
  const refusals: [string[], RegExp][] = [
    [[REPO, "9", HEAD], /^usage: merge/],
    [["shop", "9", HEAD, "fixed"], /not an owner\/name/],
    [[REPO, "0", HEAD, "fixed"], /not a PR number/],
    [[REPO, "9", "abc", "fixed"], /not a commit/],
    [[REPO, "9", HEAD, "great"], /not a review verdict/],
  ];
  for (const [args, refusal] of refusals) {
    const read = await world.read(args);
    assert.ok("refused" in read && refusal.test(read.refused), JSON.stringify(read));
  }
});

test("a ticket in another repo isn't the PR's ticket", async (t) => {
  const world = aReviewedPr(t, { closes: [{ ...TICKET, repo: "acme/other" }] });
  const read = await world.read();
  assert.ok(!("refused" in read) && read.ticket === null);
});

test("a PR that closes several tickets has no ticket", async (t) => {
  const world = aReviewedPr(t, { closes: [TICKET, { ...TICKET, number: 8 }] });
  const read = await world.read();
  assert.ok(!("refused" in read) && read.ticket === null);
});

test("a PR GitHub doesn't know has no ticket", async (t) => {
  const world = aReviewedPr(t);
  const read = await world.read([REPO, "10", HEAD, "fixed"]);
  assert.ok(!("refused" in read) && read.ticket === null, JSON.stringify(read));
});

test("a ticket that can't be read refuses the step", async (t) => {
  const world = aReviewedPr(t);
  world.github.outage = { status: 403, message: "Resource not accessible" };
  const read = await world.read();
  assert.ok("refused" in read && /can't read the ticket PR #9 closes/.test(read.refused));
});

test("the merge step says it is not built yet", async (t) => {
  const world = aReviewedPr(t);
  const printed: string[] = [];
  const end = await runMergeStep(
    { pr: { repo: REPO, number: 9 }, head: HEAD, verdict: "fixed", ticket: null },
    { github: world.github.fetch, wait: async () => {}, print: (text) => printed.push(text) },
  );
  assert.deepEqual(end, {
    outcome: "failure",
    detail: "the merge step is not built yet",
    posted: false,
  });
  assert.deepEqual(printed, ["the merge step is not built yet"]);
});
