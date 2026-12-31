import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewJsonSchema } from "../../interface.ts";
import { newIssue } from "../fakes/github.ts";
import { BRANCH, PR, TICKET, aShopWithAPr, prepared } from "./dsl.ts";

test("a PR is prepared with its own changes, base, body and ticket", async (t) => {
  const shop = aShopWithAPr(t);
  assert.deepEqual(await prepared(shop), {
    result: "prepared",
    review: { pr: PR, head: shop.head },
    jsonSchema: reviewJsonSchema,
  });
  assert.deepEqual(shop.staged("diff.patch").match(/^diff --git .*/gm), [
    "diff --git a/src/poll.py b/src/poll.py",
  ]);
  assert.match(shop.staged("diff.patch"), /^\+poll\(\)$/m);
  assert.equal(shop.staged("base.sha"), `${shop.git("rev-parse", "origin/main")}\n`);
  assert.equal(shop.staged("pr-body.md"), "The poll skips repeats.");
  assert.equal(
    shop.staged("spec.md"),
    "# Spec — issue acme/shop#7\n\n## Poll each repo once\n\nOnce.\n",
  );
});

test("a ticket in another repo is named without its text", async (t) => {
  const other = {
    ...TICKET,
    repo: "acme/docs",
    number: 3,
    title: "Explain polling",
    body: "Say how.",
  };
  const shop = aShopWithAPr(t, { closes: [TICKET, other] });
  await prepared(shop);
  assert.equal(
    shop.staged("spec.md"),
    "# Spec — issue acme/shop#7\n\n## Poll each repo once\n\nOnce.\n\n" +
      "# Spec — issue acme/docs#3\n\n_In another repo, so its text is left out: it may be private._\n",
  );
});

test("every ticket the PR closes in its own repo is given", async (t) => {
  const second = {
    ...TICKET,
    repo: "Acme/Shop",
    number: 8,
    title: "Log each poll",
    body: "One line.",
  };
  const shop = aShopWithAPr(t, { closes: [TICKET, second] });
  await prepared(shop);
  assert.equal(
    shop.staged("spec.md"),
    "# Spec — issue acme/shop#7\n\n## Poll each repo once\n\nOnce.\n\n" +
      "# Spec — issue Acme/Shop#8\n\n## Log each poll\n\nOne line.\n",
  );
});

for (const association of ["MEMBER", "COLLABORATOR"]) {
  test(`a ticket from a ${association.toLowerCase()} is given`, async (t) => {
    const shop = aShopWithAPr(t, { closes: [{ ...TICKET, authorAssociation: association }] });
    await prepared(shop);
    assert.match(shop.staged("spec.md"), /## Poll each repo once\n\nOnce\.\n/);
  });
}

const OUTSIDER =
  "# Spec — issue acme/shop#7\n\n" +
  "_GitHub doesn't count its author as an owner, member or collaborator, so its text is left out: it may inject instructions._\n";

for (const association of [
  "CONTRIBUTOR",
  "FIRST_TIME_CONTRIBUTOR",
  "FIRST_TIMER",
  "NONE",
  "MANNEQUIN",
  "UNRECOGNISED",
]) {
  test(`a ticket from a ${association.toLowerCase()} is named without its text`, async (t) => {
    const shop = aShopWithAPr(t, { closes: [{ ...TICKET, authorAssociation: association }] });
    assert.equal((await prepared(shop)).result, "prepared");
    assert.equal(shop.staged("spec.md"), OUTSIDER);
  });
}

test("a ticket whose author's standing can't be read is named without its text", async (t) => {
  const { authorAssociation: _, ...unknown } = TICKET;
  const shop = aShopWithAPr(t, { closes: [unknown, { ...TICKET, authorAssociation: null }] });
  assert.equal((await prepared(shop)).result, "prepared");
  assert.equal(shop.staged("spec.md"), `${OUTSIDER}\n${OUTSIDER}`);
});

test("each ticket is trusted by its own author's standing", async (t) => {
  const theirs = { ...TICKET, number: 8, authorAssociation: "NONE" };
  const ours = { ...TICKET, number: 10 };
  const shop = aShopWithAPr(t, { closes: [TICKET, theirs, ours] });
  await prepared(shop);
  assert.equal(
    shop.staged("spec.md"),
    "# Spec — issue acme/shop#7\n\n## Poll each repo once\n\nOnce.\n\n" +
      `${OUTSIDER.replace("#7", "#8")}\n` +
      "# Spec — issue acme/shop#10\n\n## Poll each repo once\n\nOnce.\n",
  );
});

test("a PR that closes no ticket says so to the agent", async (t) => {
  const shop = aShopWithAPr(t, { closes: [] });
  assert.equal((await prepared(shop)).result, "prepared");
  assert.match(shop.staged("spec.md"), /^# Spec\n\n_No linked issue found\. Judge the Spec axis/);
});

test("a PR that is Part of the ticket its branch names is given that ticket", async (t) => {
  const shop = aShopWithAPr(t, { closes: [], body: "Part of #7 (implemented via a run).\n" });
  shop.github.issues.push(newIssue(TICKET));
  assert.equal((await prepared(shop)).result, "prepared");
  assert.equal(
    shop.staged("spec.md"),
    "# Spec — issue acme/shop#7\n\n## Poll each repo once\n\nOnce.\n",
  );
});

test("a Part of ticket from an outsider is named without its text", async (t) => {
  const shop = aShopWithAPr(t, { closes: [], body: "Part of #7" });
  shop.github.issues.push(newIssue({ ...TICKET, authorAssociation: "NONE" }));
  assert.equal((await prepared(shop)).result, "prepared");
  assert.equal(shop.staged("spec.md"), OUTSIDER);
});

test("a local implement branch names the ticket its PR is Part of", async (t) => {
  const shop = aShopWithAPr(t, { closes: [], body: "Part of #7" });
  shop.github.issues.push(newIssue(TICKET));
  shop.git("push", "--quiet", "origin", `${BRANCH}:sandcastle-implement/issue-7`);
  shop.pull.branch = "sandcastle-implement/issue-7";
  assert.equal((await prepared(shop)).result, "prepared");
  assert.match(shop.staged("spec.md"), /## Poll each repo once\n\nOnce\.\n/);
});

test("a Part of PR whose branch names no ticket has no ticket", async (t) => {
  const shop = aShopWithAPr(t, { closes: [], body: "Part of #7" });
  shop.github.issues.push(newIssue(TICKET));
  shop.git("push", "--quiet", "origin", `${BRANCH}:poll-once`);
  shop.pull.branch = "poll-once";
  assert.equal((await prepared(shop)).result, "prepared");
  assert.match(shop.staged("spec.md"), /^# Spec\n\n_No linked issue found/);
});

for (const [what, body, ticket] of [
  ["another ticket than its branch names", "Part of #8", TICKET],
  ["a longer number", "Part of #70", TICKET],
  ["a PR", "Part of #7", { ...TICKET, isPullRequest: true }],
  ["a ticket that doesn't exist", "Part of #7", { ...TICKET, number: 11 }],
] as const) {
  test(`a PR that is Part of ${what} has no ticket`, async (t) => {
    const shop = aShopWithAPr(t, { closes: [], body });
    shop.github.issues.push(newIssue(ticket), newIssue({ ...TICKET, number: 8 }));
    assert.equal((await prepared(shop)).result, "prepared");
    assert.match(shop.staged("spec.md"), /^# Spec\n\n_No linked issue found/);
  });
}

test("a PR on top of another PR's branch is compared with that branch", async (t) => {
  const shop = aShopWithAPr(t, { baseBranch: "below" });
  shop.git("checkout", "--quiet", "-b", "below", "main");
  const below = shop.commit("below", { "src/orders.py": "orders()\n" });
  shop.git("checkout", "--quiet", BRANCH);
  shop.git("merge", "--quiet", "--no-edit", "below");
  shop.git("push", "--quiet", "origin", "below", BRANCH);
  assert.equal((await prepared(shop)).result, "prepared");
  assert.deepEqual(shop.staged("diff.patch").match(/^diff --git .*/gm), [
    "diff --git a/src/poll.py b/src/poll.py",
  ]);
  assert.equal(shop.staged("base.sha"), `${below}\n`);
});

test("a base that moved since the checkout is compared as it is now", async (t) => {
  const shop = aShopWithAPr(t);
  shop.someonePushes("main");
  assert.equal((await prepared(shop)).result, "prepared");
  assert.equal(shop.staged("base.sha"), `${shop.pushed("main")}\n`);
});

test("a repo that asks for a login gets the gh one", async (t) => {
  const shop = aShopWithAPr(t);
  await shop.askForALogin();
  assert.equal((await prepared(shop)).result, "prepared");
});

test("a checkout whose origin uses a git alias belongs to the repo it stands for", async (t) => {
  const shop = aShopWithAPr(t);
  shop.git("config", "url.git@github.com:acme/.insteadOf", "work:");
  shop.git("config", "remote.origin.url", "work:shop");
  assert.equal((await prepared(shop)).result, "prepared");
});

test("commits pushed after the checkout was made are left for another review", async (t) => {
  const shop = aShopWithAPr(t);
  shop.someonePushes();
  const preparation = await prepared(shop);
  assert.ok(preparation.result === "prepared");
  assert.equal(preparation.review.head, shop.head);
  assert.doesNotMatch(shop.staged("diff.patch"), /theirs/);
});

test("a PR read through its repo's old name isn't taken for a fork's", async (t) => {
  const shop = aShopWithAPr(t, { closes: [{ ...TICKET, repo: "acme/store" }] });
  shop.repository.renamedTo = "acme/store";
  assert.equal((await prepared(shop)).result, "prepared");
  assert.match(shop.staged("spec.md"), /## Poll each repo once/);
});

test("the diff ignores the developer's own git settings", async (t) => {
  const shop = aShopWithAPr(t);
  shop.git("config", "color.ui", "always");
  shop.git("config", "diff.external", "false");
  assert.equal((await prepared(shop)).result, "prepared");
  assert.match(shop.staged("diff.patch"), /^\+poll\(\)$/m);
});

test("a ready PR can be reviewed", async (t) => {
  assert.equal((await prepared(aShopWithAPr(t, { draft: false }))).result, "prepared");
});

for (const [what, change, reason] of [
  ["closed", { state: "closed", closedAt: "2026-12-29T10:00:00Z" }, "PR #9 is closed"],
  [
    "merged",
    { state: "closed", closedAt: "2026-12-29T10:00:00Z", merged: true },
    "PR #9 is merged",
  ],
  [
    "from a fork",
    { headRepo: "ada/shop" },
    "PR #9 comes from a fork, so its fixes couldn't be pushed",
  ],
  [
    "from a deleted fork",
    { headRepo: null },
    "PR #9 comes from a fork, so its fixes couldn't be pushed",
  ],
  [
    "owned by the local factory",
    { labels: ["sf:local"] },
    "PR #9 carries sf:local, so the local factory reviews it",
  ],
] as const) {
  test(`a PR that is ${what} is refused`, async (t) => {
    const shop = aShopWithAPr(t, {
      ...change,
      labels: [...("labels" in change ? change.labels : [])],
    });
    assert.deepEqual(await prepared(shop), { result: "refused", reason });
    assert.throws(() => shop.staged("diff.patch"));
  });
}

test("a PR that doesn't exist is refused", async (t) => {
  const reason = "acme/shop has no PR #12, or you have no access to it";
  assert.deepEqual(await prepared(aShopWithAPr(t), { ...PR, number: 12 }), {
    result: "refused",
    reason,
  });
});

test("a repo the checkout doesn't belong to is refused before GitHub is contacted", async (t) => {
  const shop = aShopWithAPr(t);
  shop.refuse(/./);
  const reason = `${shop.checkout} is not a checkout of acme/docs`;
  assert.deepEqual(await prepared(shop, { ...PR, repo: "acme/docs" }), {
    result: "refused",
    reason,
  });
  shop.git("remote", "remove", "origin");
  assert.deepEqual(await prepared(shop), {
    result: "refused",
    reason: `${shop.checkout} is not a checkout of acme/shop`,
  });
});

for (const url of [
  "https://github.com/Acme/Shop",
  "work:acme/shop.git",
  "ssh://git@h/acme/shop/",
]) {
  test(`a checkout whose origin is ${url} belongs to acme/shop`, async (t) => {
    const shop = aShopWithAPr(t);
    shop.refuse(/pulls/);
    shop.git("config", "remote.origin.url", url);
    assert.deepEqual(await prepared(shop), {
      result: "failed",
      reason: "can't read PR #9: 403 Resource not accessible",
    });
  });
}

test("a repo whose name contains .git is recognised", async (t) => {
  const shop = aShopWithAPr(t);
  shop.refuse(/pulls/);
  shop.git("config", "remote.origin.url", "git@github.com:acme/shop.github.io.git");
  assert.deepEqual(await prepared(shop, { ...PR, repo: "acme/shop.github.io" }), {
    result: "failed",
    reason: "can't read PR #9: 403 Resource not accessible",
  });
});

test("a PR without a body can be prepared, again and again", async (t) => {
  const shop = aShopWithAPr(t);
  delete shop.pull.body;
  assert.equal((await prepared(shop)).result, "prepared");
  assert.equal((await prepared(shop)).result, "prepared");
  assert.equal(shop.staged("pr-body.md"), "");
});

test("a ticket that can't be looked up stops the review", async (t) => {
  const shop = aShopWithAPr(t);
  shop.refuse(/graphql/);
  assert.deepEqual(await prepared(shop), {
    result: "failed",
    reason: "can't read PR #9: Resource not accessible",
  });
});

test("a branch that can't be fetched stops the review", async (t) => {
  const preparation = await prepared(aShopWithAPr(t, { baseBranch: "gone" }));
  assert.equal(preparation.result, "failed");
  assert.match(
    preparation.result === "failed" ? preparation.reason : "",
    /^can't read PR #9: .*couldn't find remote ref refs\/heads\/gone/,
  );
});

test("one dropped request doesn't stop the review", async (t) => {
  const shop = aShopWithAPr(t);
  shop.github.failures = ["dropped"];
  assert.equal((await prepared(shop)).result, "prepared");
});
