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
    failingRequest,
  }: {
    body: string;
    merged: boolean;
    request?: typeof POST | typeof DRY_RUN;
    told?: string[];
    failingRequest?: number;
  },
) {
  return implement(t, {
    request,
    change: (shop: Shop) => {
      Object.assign(shop.ticket, { body, labels: ["sf:local", "agent:implement"], comments: told });
      shop.repository.pulls.push(
        { number: 8, branch: BRANCH, state: "closed", closedAt: "2026-12-30T09:00:00Z", merged },
        { number: 9, branch: BRANCH, state: "closed", closedAt: "2026-12-31T09:00:00Z", merged },
        { number: 6, branch: BRANCH, state: "closed", closedAt: "2026-12-29T09:00:00Z", merged },
        { number: 7, branch: "other", state: "closed", closedAt: "2026-12-31T10:00:00Z", merged },
      );
      if (failingRequest !== undefined) {
        shop.github.failures = [...Array(failingRequest).fill(null), "refused"];
      }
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
  assert.match(newPullBody(shop) ?? "", /^Finishes #12 /);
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

for (const [failingRequest, does] of [
  [2, "read the closed PRs of sandcastle-implement/issue-12"],
  [3, "read the comments on #12"],
  [4, "remove agent:implement"],
] as const) {
  test(`a stop that can't ${does} fails before it comments`, async (t) => {
    const { shop, run } = await after(t, { body: PLAN(5), merged: false, failingRequest });
    assert.ok(run.result === "failed", JSON.stringify(run));
    assert.ok(run.reason.startsWith(`can't ${does}: `), run.reason);
    assert.deepEqual(shop.ticket.comments, []);
  });
}

test("a stop that can't comment says it removed agent:implement", async (t) => {
  const { shop, run } = await after(t, { body: PLAN(5), merged: false, failingRequest: 5 });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.match(
    run.reason,
    /^can't say the ticket waits for a human: .*; already done: removed agent:implement$/,
  );
  assert.deepEqual(shop.ticket.labels, ["sf:local"]);
});

test("a tick that can't be written fails the run", async (t) => {
  const { run } = await after(t, { body: PLAN(), merged: true, failingRequest: 3 });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.match(run.reason, /^can't tick the PRs checklist: .*; already done: nothing$/);
});

test("a stop is not mistaken for another comment on the ticket", async (t) => {
  const { run } = await after(t, { body: PLAN(5), merged: false, told: ["Looks good."] });
  assert.deepEqual(run, { result: "refused", reason: STOP });
});

test("after the last PR is closed without merging, it is built again as today", async (t) => {
  const { shop, run } = await after(t, { body: PLAN(5, 6), merged: false });
  assert.equal(run.result, "pr-opened");
  assert.deepEqual(shop.ticket.comments, []);
});

test("a PR closed after every item was ticked changes nothing", async (t) => {
  const { shop, run } = await after(t, { body: PLAN(4, 5, 6), merged: false });
  assert.equal(run.result, "pr-opened");
  assert.equal(shop.ticket.body, PLAN(4, 5, 6));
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
