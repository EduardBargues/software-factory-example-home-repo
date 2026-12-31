import { test } from "node:test";
import assert from "node:assert/strict";
import { BRANCH, FIX, PR, aShopWithAPr, published, report } from "./dsl.ts";

const BLOCKING = { kind: "blocking", path: "src/poll.py", note: "has no test" };
const READY = { outcome: "review-ready", posted: true };
const BLOCKED = { outcome: "review-blocked", detail: "changes-required", posted: true };

test("a clean review is posted and the PR marked ready", async (t) => {
  const shop = aShopWithAPr(t);
  const { end, printed } = await published(shop);
  assert.deepEqual(end, { ...READY, detail: "good-as-is" });
  assert.deepEqual(printed, []);
  assert.deepEqual(shop.comments, [
    `## Automated review (agent:review)

## Fixed
Nothing.

## Left for a human
Nothing.

## Spec
- ✅ Each repo is polled once — new scenario

**Test grading:** skipped, CI has no grading of this commit

**Verdict: good-as-is** — no findings

---
No fixes were needed. Marking ready for human review.
`,
  ]);
  assert.equal(shop.pull.draft, false);
  assert.deepEqual(shop.labels(), ["agent:review", "closes-ticket:7"]);
  assert.equal(shop.pushed(), shop.head);
});

test("the agent's fixes are pushed and the review names them", async (t) => {
  const shop = aShopWithAPr(t);
  const fix = shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  const { end } = await published(shop, report({ fixed: [FIX] }));
  assert.deepEqual(end, { ...READY, detail: "fixed" });
  assert.equal(shop.pushed(), fix);
  assert.equal(shop.comments.length, 1);
  assert.ok(shop.comments[0]?.includes("## Fixed\n- `src/poll.py:3` — extracted the dedup"));
  assert.ok(
    shop.comments[0]?.includes(
      "\n---\nFixes are committed on the branch and went through the pre-commit brakes. Marking ready for human review.\n",
    ),
  );
  assert.equal(shop.pull.draft, false);
});

test("the named fixes are pushed, wherever the checkout is", async (t) => {
  const shop = aShopWithAPr(t);
  const fix = shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  shop.git("switch", "--quiet", "--detach", shop.head);
  const { end } = await published(shop, report({ fixed: [FIX] }), { pr: PR, head: shop.head }, fix);
  assert.deepEqual(end, { ...READY, detail: "fixed" });
  assert.equal(shop.pushed(), fix);
});

test("a PR that needs changes gets its fixes and a label, and stays draft", async (t) => {
  const shop = aShopWithAPr(t);
  const fix = shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  const { end } = await published(shop, report({ fixed: [FIX], left: [BLOCKING] }));
  assert.deepEqual(end, BLOCKED);
  assert.equal(shop.pushed(), fix);
  assert.ok(
    shop.comments[0]?.includes("Changes are required, so the PR stays draft for a human.\n"),
  );
  assert.deepEqual(shop.labels(), ["agent:review", "closes-ticket:7", "review:changes-required"]);
  assert.equal(shop.pull.draft, true);
});

test("a ready PR that needs changes goes back to draft", async (t) => {
  const shop = aShopWithAPr(t, { draft: false });
  assert.deepEqual((await published(shop, report({ left: [BLOCKING] }))).end, BLOCKED);
  assert.equal(shop.pull.draft, true);
  assert.deepEqual(shop.labels(), ["agent:review", "closes-ticket:7", "review:changes-required"]);
});

test("a PR that needed changes loses the label once it passes", async (t) => {
  const shop = aShopWithAPr(t, { labels: ["review:changes-required"] });
  assert.equal((await published(shop)).end.outcome, "review-ready");
  assert.deepEqual(shop.labels(), ["agent:review", "closes-ticket:7"]);
  assert.equal(shop.pull.draft, false);
});

test("GitHub isn't asked to change what is already right", async (t) => {
  const passing = aShopWithAPr(t, { draft: false });
  passing.refuse(/graphql|DELETE/);
  assert.equal((await published(passing)).end.outcome, "review-ready");
  const failing = aShopWithAPr(t);
  failing.refuse(/graphql/);
  assert.deepEqual((await published(failing, report({ left: [BLOCKING] }))).end, BLOCKED);
});

test("a fix may change what is no brake setting in pyproject.toml", async (t) => {
  const shop = aShopWithAPr(t);
  const fix = shop.commit(BRANCH, {
    "pyproject.toml": '[project]\nname = "shop"\n[tool.mypy]\nstrict = true\n',
  });
  assert.equal((await published(shop, report({ fixed: [FIX] }))).end.detail, "fixed");
  assert.equal(shop.pushed(), fix);
});

test("fixes reach a repo that asks for a login with the gh one", async (t) => {
  const shop = aShopWithAPr(t);
  const fix = shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  await shop.askForALogin();
  assert.deepEqual((await published(shop, report({ fixed: [FIX] }))).end.detail, "fixed");
  assert.equal(shop.pushed(), fix);
});

test("a label that someone removed meanwhile doesn't stop the review", async (t) => {
  const shop = aShopWithAPr(t, { labels: ["review:changes-required"] });
  const { fetch } = shop;
  shop.fetch = (input, init) => {
    if (init?.method === "DELETE") shop.labels().pop();
    return fetch(input, init);
  };
  assert.deepEqual((await published(shop)).end, { ...READY, detail: "good-as-is" });
  assert.equal(shop.pull.draft, false);
});

for (const [what, request, labels, left] of [
  ["adding the label", /^POST .*labels/, [], [BLOCKING]],
  ["removing the label", /^DELETE .*labels/, ["review:changes-required"], []],
  ["changing the draft state", /graphql/, [], []],
] as const) {
  test(`one dropped request while ${what} doesn't stop the review`, async (t) => {
    const shop = aShopWithAPr(t, { labels: [...labels] });
    shop.dropOnce(request);
    const { end } = await published(shop, report({ left: [...left] }));
    assert.notEqual(end.outcome, "failure", end.detail);
    assert.equal(shop.comments.length, 1);
  });
}
