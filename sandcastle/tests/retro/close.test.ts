import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { readRetroStep, runRetroStep } from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeIssue } from "../fakes/github.ts";
import type { FakePull } from "../fakes/github-repo.ts";

const MARKER = "<!-- factory:plan -->\n";

const PLAN = (...tickedBy: number[]) =>
  [
    `${MARKER}## PRs\n`,
    ...["Read", "Write", "Show"].map((item, i) =>
      tickedBy[i] ? `- [x] ${item} (#${tickedBy[i]})` : `- [ ] ${item}`,
    ),
    "\n## Notes\n\n- [ ] Not a PR",
  ].join("\n");

async function closed(
  t: TestContext,
  {
    body,
    merged,
    branch = "agent/implement/issue-7",
    pr = "9",
    ticketNumber = 7,
    earlier = [],
    byOutsider = false,
  }: {
    body: string;
    merged: boolean;
    branch?: string;
    pr?: string;
    ticketNumber?: number;
    earlier?: FakePull[];
    byOutsider?: boolean;
  },
): Promise<{ last: unknown; base: unknown; ticket: FakeIssue; sent: string[] }> {
  const pull = { number: 9, branch, state: "closed" as const, merged, mergeCommit: "c9" };
  const github = fakeGithub(
    t,
    [
      "GET issue",
      "GET issue/comments",
      "PATCH comment",
      "POST issue/comments",
      "POST issue/labels",
      "DELETE issue/labels",
    ],
    {
      repository: {
        pulls: [{ ...pull, closedAt: "2026-12-31T10:00:00Z" }, ...earlier],
        artifacts: [],
        workflows: [],
        workflowRuns: [],
        branches: {},
      },
    },
  );
  const ticket = newIssue({
    repo: "acme/shop",
    number: ticketNumber,
    title: "Poll",
    body: "Build it.",
    ...(byOutsider ? { peopleSay: [body] } : { comments: [body] }),
    labels: ["agent:implement"],
  });
  github.issues.push(ticket);
  const sent: string[] = [];
  const step = readRetroStep(["close", pr, "acme/shop"]);
  if (step.kind !== "close") return assert.fail(`close was refused: ${JSON.stringify(step)}`);
  const end = await runRetroStep(step, {
    async github(input, init) {
      if (init?.method && init.method !== "GET")
        sent.push(`${init.method} ${new URL(String(input)).pathname}`);
      return github.fetch(input, init);
    },
    print: () => {},
    checkout: "/srv/work/shop",
    home: "/srv/dev",
    stagedFilesFolder: ".factory/retro",
    localRunsFolder: ".sandcastle/logs",
    runUrl: "",
  });
  assert.equal(end.result, "done");
  return { last: end.outputs.last, base: end.outputs.base, ticket, sent };
}

test("when the first of three PRs merges, its item is ticked and implement starts the next", async (t) => {
  const { last, ticket, sent } = await closed(t, { body: PLAN(), merged: true });
  assert.equal(last, false);
  assert.equal(ticket.comments[0], PLAN(9));
  assert.deepEqual(sent.slice(-2), [
    "DELETE /repos/acme/shop/issues/7/labels/agent%3Aimplement",
    "POST /repos/acme/shop/issues/7/labels",
  ]);
  assert.deepEqual(ticket.labels, ["agent:implement"]);
});

test("when the last PR merges, its item is ticked and the retro runs", async (t) => {
  const { last, ticket, sent } = await closed(t, { body: PLAN(5, 6), merged: true });
  assert.equal(last, true);
  assert.equal(ticket.comments[0], PLAN(5, 6, 9));
  assert.deepEqual(sent, ["PATCH /repos/acme/shop/issues/comments/7000"]);
});

test("when a middle PR is closed without merging, the ticket waits for a human", async (t) => {
  const { last, ticket, sent } = await closed(t, { body: PLAN(5), merged: false });
  assert.equal(last, false);
  assert.equal(ticket.comments[0], PLAN(5));
  assert.deepEqual(sent, ["POST /repos/acme/shop/issues/7/comments"]);
  assert.match(ticket.comments[1] ?? "", /PR #9 was closed without merging.*a human/s);
});

test("when the last PR is closed without merging, the retro runs", async (t) => {
  const { last, sent } = await closed(t, { body: PLAN(5, 6), merged: false });
  assert.equal(last, true);
  assert.deepEqual(sent, []);
});

test("a close run again after its PR's item was ticked changes nothing", async (t) => {
  const middle = await closed(t, { body: PLAN(9), merged: true });
  assert.equal(middle.last, false);
  assert.deepEqual(middle.sent, []);
  const last = await closed(t, { body: PLAN(5, 6, 9), merged: true });
  assert.equal(last.last, true);
  assert.deepEqual(last.sent, []);
});

test("a ticket with no plan is closed by its single PR, as today", async (t) => {
  const { last, ticket, sent } = await closed(t, {
    body: "## PRs\n\n- [ ] Read\n- [ ] Write",
    merged: true,
  });
  assert.equal(last, true);
  assert.equal(ticket.comments[0], "## PRs\n\n- [ ] Read\n- [ ] Write");
  assert.deepEqual(sent, []);
});

test("a marked comment with no PRs yet is no plan, so its PR is the last", async (t) => {
  const { last, sent } = await closed(t, { body: `${MARKER}Soon.`, merged: true });
  assert.equal(last, true);
  assert.deepEqual(sent, []);
});

test("a plan posted by an outsider is not the ticket's plan", async (t) => {
  const { last, sent } = await closed(t, { body: PLAN(), merged: true, byOutsider: true });
  assert.equal(last, true);
  assert.deepEqual(sent, []);
});

test("a PR closed after every item was ticked is its ticket's last", async (t) => {
  const { last, sent } = await closed(t, { body: PLAN(4, 5, 6), merged: true });
  assert.equal(last, true);
  assert.deepEqual(sent, []);
});

test("a PR whose branch names no ticket is its ticket's last", async (t) => {
  const { last, sent } = await closed(t, { body: PLAN(), merged: true, branch: "fix-poll" });
  assert.equal(last, true);
  assert.deepEqual(sent, []);
});

test("a close of a PR that isn't there stops", async (t) => {
  await assert.rejects(closed(t, { body: PLAN(), merged: true, pr: "8" }), {
    message: "acme/shop has no PR #8",
  });
});

test("a close of a PR whose ticket isn't there stops", async (t) => {
  await assert.rejects(closed(t, { body: PLAN(), merged: true, ticketNumber: 6 }), {
    message: "acme/shop has no ticket #7, which PR #9 names",
  });
});

test("close needs a PR number and an owner/name", () => {
  const usage = /\nusage: cloud\.ts retro schema \|/;
  const nine = readRetroStep(["close", "nine", "acme/shop"]);
  assert.match(nine.kind === "refused" ? nine.reason : "", /^nine is not a PR number/);
  assert.match(nine.kind === "refused" ? nine.reason : "", usage);
  const shop = readRetroStep(["close", "9", "shop"]);
  assert.match(shop.kind === "refused" ? shop.reason : "", /^shop is not an owner\/name/);
});

const mergedPr = (number: number): FakePull => ({
  number,
  branch: "agent/implement/issue-7",
  state: "closed",
  closedAt: "2026-12-30T10:00:00Z",
  merged: true,
  mergeCommit: `c${number}`,
});

test("the last PR's tests are scored from before the ticket's first PR merged", async (t) => {
  const { last, base } = await closed(t, {
    body: PLAN(5, 6),
    merged: true,
    earlier: [mergedPr(5), mergedPr(6)],
  });
  assert.equal(last, true);
  assert.equal(base, "c5^");
});

test("a ticket with no plan scores its PR's tests from its parent", async (t) => {
  const { base } = await closed(t, { body: "Build it.", merged: true });
  assert.equal(base, "HEAD^");
});

test("a ticket whose plan has one PR scores its tests from its parent", async (t) => {
  const { base } = await closed(t, { body: MARKER + "## PRs\n\n- [ ] Read", merged: true });
  assert.equal(base, "HEAD^");
});

test("a close run again on the last PR still scores from before the first PR merged", async (t) => {
  const { base } = await closed(t, {
    body: PLAN(5, 6, 9),
    merged: true,
    earlier: [mergedPr(5), mergedPr(6)],
  });
  assert.equal(base, "c5^");
});

test("a last PR closed without merging scores nothing from an earlier PR", async (t) => {
  const { base } = await closed(t, {
    body: PLAN(5, 6),
    merged: false,
    earlier: [mergedPr(5), mergedPr(6)],
  });
  assert.equal(base, "HEAD^");
});

test("a first item ticked by a PR that never merged scores the last PR alone", async (t) => {
  const { base } = await closed(t, {
    body: PLAN(5, 6),
    merged: true,
    earlier: [{ ...mergedPr(5), merged: false }, mergedPr(6)],
  });
  assert.equal(base, "HEAD^");
});

test("a middle PR's tests are not scored, so its base stays its parent", async (t) => {
  const { last, base } = await closed(t, {
    body: PLAN(5),
    merged: true,
    earlier: [mergedPr(5)],
  });
  assert.equal(last, false);
  assert.equal(base, "HEAD^");
});

test("a plan ticked by hand with no PR tags scores the last PR alone", async (t) => {
  const { last, base } = await closed(t, { body: MARKER + "## PRs\n\n- [x] Read", merged: true });
  assert.equal(last, true);
  assert.equal(base, "HEAD^");
});

test("a first item with spaces after its PR tag still scores from before that PR", async (t) => {
  const { base } = await closed(t, {
    body: MARKER + "## PRs\n\n- [x] Read (#5)  \n- [ ] Write",
    merged: true,
    earlier: [mergedPr(5)],
  });
  assert.equal(base, "c5^");
});
