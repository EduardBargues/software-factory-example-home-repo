import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { readRetroStep, runRetroStep } from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeIssue } from "../fakes/github.ts";

const PLAN = (...tickedBy: number[]) =>
  [
    "Build it.\n\n## PRs\n",
    ...["Read", "Write", "Show"].map((item, i) =>
      tickedBy[i] ? `- [x] ${item} (#${tickedBy[i]})` : `- [ ] ${item}`,
    ),
    "\n## Out of scope\n\n- [ ] Not a PR",
  ].join("\n");

async function closed(
  t: TestContext,
  { body, merged }: { body: string; merged: boolean },
): Promise<{ last: unknown; ticket: FakeIssue; sent: string[] }> {
  const pull = { number: 9, branch: "agent/implement/issue-7", state: "closed" as const, merged };
  const github = fakeGithub(
    t,
    ["GET issue", "PATCH issue", "POST issue/comments", "POST issue/labels", "DELETE issue/labels"],
    {
      repository: {
        pulls: [{ ...pull, closedAt: "2026-12-31T10:00:00Z" }],
        artifacts: [],
        workflows: [],
        workflowRuns: [],
        branches: {},
      },
    },
  );
  const ticket = newIssue({
    repo: "acme/shop",
    number: 7,
    title: "Poll",
    body,
    labels: ["agent:implement"],
  });
  github.issues.push(ticket);
  const sent: string[] = [];
  const step = readRetroStep(["close", "9", "acme/shop"]);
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
  });
  assert.equal(end.result, "done");
  return { last: end.outputs.last, ticket, sent };
}

test("when the first of three PRs merges, its item is ticked and implement starts the next", async (t) => {
  const { last, ticket, sent } = await closed(t, { body: PLAN(), merged: true });
  assert.equal(last, false);
  assert.equal(ticket.body, PLAN(9));
  assert.deepEqual(sent.slice(-2), [
    "DELETE /repos/acme/shop/issues/7/labels/agent%3Aimplement",
    "POST /repos/acme/shop/issues/7/labels",
  ]);
  assert.deepEqual(ticket.labels, ["agent:implement"]);
});

test("when the last PR merges, its item is ticked and the retro runs", async (t) => {
  const { last, ticket, sent } = await closed(t, { body: PLAN(5, 6), merged: true });
  assert.equal(last, true);
  assert.equal(ticket.body, PLAN(5, 6, 9));
  assert.deepEqual(sent, ["PATCH /repos/acme/shop/issues/7"]);
});

test("when a middle PR is closed without merging, the ticket waits for a human", async (t) => {
  const { last, ticket, sent } = await closed(t, { body: PLAN(5), merged: false });
  assert.equal(last, false);
  assert.equal(ticket.body, PLAN(5));
  assert.deepEqual(sent, ["POST /repos/acme/shop/issues/7/comments"]);
  assert.match(ticket.comments[0] ?? "", /PR #9 was closed without merging.*a human/s);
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

test("a ticket with no PRs checklist is closed by its single PR, as today", async (t) => {
  const { last, ticket, sent } = await closed(t, {
    body: "Build it.\n\n- [ ] a note",
    merged: true,
  });
  assert.equal(last, true);
  assert.equal(ticket.body, "Build it.\n\n- [ ] a note");
  assert.deepEqual(sent, []);
});

test("close needs a PR number and an owner/name", () => {
  assert.equal(readRetroStep(["close", "nine", "acme/shop"]).kind, "refused");
});
