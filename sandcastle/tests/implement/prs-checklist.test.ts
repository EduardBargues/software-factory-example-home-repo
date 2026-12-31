import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import type { Shop } from "./dsl.ts";
import { BRANCH, DRY_RUN, POST, implement } from "./run-dsl.ts";

const PLAN = (...tickedBy: number[]) =>
  [
    "Build it.\n\n## PRs\n",
    ...["Read", "Write", "Show"].map((item, i) =>
      tickedBy[i] ? `- [x] ${item} (#${tickedBy[i]})` : `- [ ] ${item}`,
    ),
    "\n## Out of scope\n\n- [ ] Not a PR",
  ].join("\n");

const STOP =
  "PR #9 was closed without merging, so this ticket's next PR waits for a human: rebuild it, or edit the PRs checklist, then add `agent:implement` again.";

function after(
  t: TestContext,
  {
    body,
    merged,
    request = POST,
    told = [],
  }: { body: string; merged: boolean; request?: typeof POST | typeof DRY_RUN; told?: string[] },
) {
  return implement(t, {
    request,
    change: (shop: Shop) => {
      Object.assign(shop.ticket, { body, labels: ["sf:local", "agent:implement"], comments: told });
      shop.repository.pulls.push(
        { number: 8, branch: BRANCH, state: "closed", closedAt: "2026-12-30T09:00:00Z", merged },
        { number: 9, branch: BRANCH, state: "closed", closedAt: "2026-12-31T09:00:00Z", merged },
        { number: 7, branch: "other", state: "closed", closedAt: "2026-12-31T10:00:00Z", merged },
      );
    },
  });
}

const newPullBody = (shop: Shop): string | undefined =>
  shop.repository.pulls.find(({ state }) => state === "open")?.body;

test("after the first of three PRs merges, its item is ticked before the next is built", async (t) => {
  const { shop, run, staged } = await after(t, { body: PLAN(), merged: true });
  assert.equal(run.result, "pr-opened");
  assert.equal(shop.ticket.body, PLAN(9));
  assert.ok(staged?.endsWith(`## Body\n${PLAN(9)}\n`));
  assert.match(newPullBody(shop) ?? "", /^Part of #12 /);
});

test("after the second of three PRs merges, the next PR closes the ticket", async (t) => {
  const { shop } = await after(t, { body: PLAN(5), merged: true });
  assert.equal(shop.ticket.body, PLAN(5, 9));
  assert.match(newPullBody(shop) ?? "", /^Closes #12 /);
});

test("a dry run stages the ticked item and leaves the ticket as it was", async (t) => {
  const { shop, run, staged } = await after(t, { body: PLAN(), merged: true, request: DRY_RUN });
  assert.equal(run.result, "committed");
  assert.equal(shop.ticket.body, PLAN());
  assert.ok(staged?.endsWith(`## Body\n${PLAN(9)}\n`));
});

test("after a middle PR is closed without merging, the ticket waits for a human", async (t) => {
  const { shop, run, asked } = await after(t, { body: PLAN(5), merged: false });
  assert.deepEqual(run, { result: "refused", reason: STOP });
  assert.deepEqual(asked, []);
  assert.equal(shop.ticket.body, PLAN(5));
  assert.deepEqual(shop.ticket.comments, [STOP]);
  assert.deepEqual(shop.ticket.labels, ["sf:local"]);
});

test("a stop whose label can't be removed posts no comment, so it stops again", async (t) => {
  const { shop, run } = await implement(t, {
    request: POST,
    change: (shop: Shop) => {
      Object.assign(shop.ticket, { body: PLAN(5), labels: ["sf:local", "agent:implement"] });
      shop.repository.pulls.push({
        number: 9,
        branch: BRANCH,
        state: "closed",
        closedAt: "2026-12-31T09:00:00Z",
        merged: false,
      });
      shop.github.failures = [null, null, null, null, "refused"];
    },
  });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.match(run.reason, /^can't remove agent:implement: .*; already done: nothing$/);
  assert.deepEqual(shop.ticket.comments, []);
});

test("a stop says the ticket was told", async (t) => {
  const { summary } = await after(t, { body: PLAN(5), merged: false });
  assert.partialDeepStrictEqual(summary, { outcome: "failure", posted: true });
});

test("a dry run after a closed middle PR stops and tells no one", async (t) => {
  const { shop, run } = await after(t, { body: PLAN(5), merged: false, request: DRY_RUN });
  assert.deepEqual(run, { result: "refused", reason: STOP });
  assert.deepEqual(shop.ticket.comments, []);
  assert.deepEqual(shop.ticket.labels, ["sf:local", "agent:implement"]);
});

test("once a human hands the stopped ticket back, its next PR is built", async (t) => {
  const { shop, run } = await after(t, { body: PLAN(5), merged: false, told: [STOP] });
  assert.equal(run.result, "pr-opened");
  assert.equal(shop.ticket.body, PLAN(5));
});

test("an item already ticked for the PR is not ticked again", async (t) => {
  const { shop } = await after(t, { body: PLAN(9), merged: true });
  assert.equal(shop.ticket.body, PLAN(9));
  assert.match(newPullBody(shop) ?? "", /^Part of #12 /);
});

test("a ticket with no PRs checklist is built as today after its PR closed", async (t) => {
  const { shop, run } = await after(t, { body: "Build it.\n\n- [ ] a note", merged: false });
  assert.equal(run.result, "pr-opened");
  assert.equal(shop.ticket.body, "Build it.\n\n- [ ] a note");
  assert.deepEqual(shop.ticket.comments, []);
});
