import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { BRANCH, FIX, HOME, PR, RUN_URL, aShopWithAPr, published, report } from "./dsl.ts";
import type { Shop } from "./dsl.ts";

const RUN_LOG = `See the [run log](${RUN_URL}).`;
const FIXED = report({ fixed: [FIX] });
const BLOCKED = report({ left: [{ kind: "blocking", path: null, note: "has no test" }] });
const REFUSED = "403 Resource not accessible";
const QUERY_REFUSED = "Resource not accessible";

const fix = (shop: Shop): string => shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });

function assertUntouched(shop: Shop, note: string): void {
  assert.deepEqual(shop.comments, [`_${note} ${RUN_LOG}_`]);
  assert.equal(shop.pushed(), shop.head);
  assert.equal(shop.pull.draft, true);
  assert.deepEqual(shop.labels(), ["agent:review", "closes-ticket:7"]);
}

const failure = (detail: string, posted = false) => ({ outcome: "failure", detail, posted });

test("an agent that fails leaves a note and publishes nothing", async (t) => {
  const shop = aShopWithAPr(t);
  fix(shop);
  const { end, printed } = await published(shop, { result: "failed", error: "its step failed" });
  assert.deepEqual(end, failure("the agent failed: its step failed"));
  assert.deepEqual(printed, ["the agent failed: its step failed"]);
  assertUntouched(
    shop,
    "The review run failed before posting a review: the agent failed. The PR was left as it is.",
  );
});

test("checks that crashed push nothing", async (t) => {
  const shop = aShopWithAPr(t);
  fix(shop);
  const { end } = await published(shop, { result: "answered", answer: FIXED, work: null });
  assert.deepEqual(
    end,
    failure("the checks of the agent's work crashed, so nothing was pushed: see their step's log"),
  );
  assertUntouched(
    shop,
    "The review run failed before posting a review: the checks of the agent's work crashed. The PR was left as it is.",
  );
});

test("a checkout whose commits can't be read is not published", async (t) => {
  const shop = aShopWithAPr(t);
  rmSync(join(shop.checkout, ".git"), { recursive: true });
  const { end } = await published(shop);
  assert.match(end.detail, /^git failed: .*not a git repository/);
  assert.equal(shop.pull.draft, true);
});

test("changes the agent didn't commit stop the review", async (t) => {
  const shop = aShopWithAPr(t);
  writeFileSync(join(shop.checkout, "src/new.py"), "new()\n");
  writeFileSync(join(shop.checkout, "src/poll.py"), "poll_once()\n");
  const { end } = await published(shop);
  assert.deepEqual(
    end,
    failure(
      "the agent left uncommitted changes in the checkout (src/poll.py, src/new.py), and every fix must be committed through the brakes",
    ),
  );
  assertUntouched(
    shop,
    "The review run failed before posting a review: the agent left uncommitted changes. The PR was left as it is.",
  );
});

for (const [what, files, detail, note] of [
  [
    "a protected path",
    { "ruff.toml": "x = 1\n", ".github/x.yml": "x\n" },
    "the agent's commits touch protected paths: .github/x.yml, ruff.toml",
    "They touch protected paths: `.github/x.yml`, `ruff.toml`.",
  ],
  [
    "a brake setting",
    { "pyproject.toml": "[tool.mypy]\nstrict = false\n" },
    "the agent's commits change brake settings in pyproject.toml: tool.mypy.strict",
    "They change brake settings in `pyproject.toml`: `tool.mypy.strict`.",
  ],
  [
    "two brake settings",
    { "pyproject.toml": "[tool.mypy]\nstrict = false\nwarn_return_any = false\n" },
    "the agent's commits change brake settings in pyproject.toml: tool.mypy.strict, tool.mypy.warn_return_any",
    "They change brake settings in `pyproject.toml`: `tool.mypy.strict`, `tool.mypy.warn_return_any`.",
  ],
  [
    "both",
    { "ruff.toml": "x = 1\n", "pyproject.toml": "[tool.mypy]\nstrict = false\n" },
    "the agent's commits touch protected paths: ruff.toml; the agent's commits change brake settings in pyproject.toml: tool.mypy.strict",
    "They touch protected paths: `ruff.toml`. They change brake settings in `pyproject.toml`: `tool.mypy.strict`.",
  ],
] as const) {
  test(`fixes that change ${what} are refused, naming it`, async (t) => {
    const shop = aShopWithAPr(t);
    shop.commit(BRANCH, files);
    const { end } = await published(shop, FIXED);
    assert.deepEqual(end, failure(detail));
    assertUntouched(
      shop,
      `The review run refused to push its fixes. ${note} The PR was left as it is.`,
    );
  });
}

test("the named fixes are checked, wherever the checkout is", async (t) => {
  const shop = aShopWithAPr(t);
  const touching = shop.commit(BRANCH, { "ruff.toml": "x = 1\n" });
  shop.git("switch", "--quiet", "--detach", shop.head);
  const { end } = await published(shop, FIXED, { pr: PR, head: shop.head }, touching);
  assert.deepEqual(end, failure("the agent's commits touch protected paths: ruff.toml"));
});

test("a protected path changed and changed back is still refused", async (t) => {
  const shop = aShopWithAPr(t);
  shop.commit(BRANCH, { "ruff.toml": "x = 1\n" });
  shop.git("revert", "--no-edit", "HEAD");
  const { end } = await published(shop, FIXED);
  assert.deepEqual(end, failure("the agent's commits touch protected paths: ruff.toml"));
});

test("fixes that can't be checked are not pushed", async (t) => {
  const shop = aShopWithAPr(t);
  const head = shop.commit(BRANCH, { "pyproject.toml": "strict =\n" });
  shop.git("push", "--quiet", "origin", BRANCH);
  fix(shop);
  const { end, printed } = await published(shop, FIXED, { pr: PR, head });
  assert.deepEqual(end, failure("the review failed: see the run log"));
  assert.match(
    printed.join(),
    /^the brake-settings check could not run, so nothing was pushed: .*TOMLDecodeError/,
  );
  assert.doesNotMatch(printed.join(), /Command failed/);
  assert.equal(shop.pushed(), head);
  assert.deepEqual(shop.comments, [
    `_The review run failed before posting a review: the brake-settings check could not run. The PR was left as it is. ${RUN_LOG}_`,
  ]);
});

test("a brake-settings check that names paths and then dies is broken, not a refusal", async (t) => {
  const shop = aShopWithAPr(t);
  fix(shop);
  const bin = mkdtempSync(join(tmpdir(), "dying-uv-"));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(bin, { recursive: true });
  });
  const uv = "#!/bin/sh\necho ruff.toml\necho 'uv died' >&2\nexit 2\n";
  writeFileSync(join(bin, "uv"), uv, { mode: 0o755 });
  process.env.PATH = `${bin}${delimiter}${path}`;
  const { end } = await published(shop, FIXED);
  assert.deepEqual(
    end,
    failure("the brake-settings check could not run, so nothing was pushed: uv died"),
  );
  assert.equal(shop.pushed(), shop.head);
});

test("a PR that got new commits during the review is left alone", async (t) => {
  const shop = aShopWithAPr(t);
  fix(shop);
  shop.someonePushes();
  const theirs = shop.pushed();
  const { end } = await published(shop, FIXED);
  assert.deepEqual(
    end,
    failure("the PR got new commits during the review, so the review is out of date"),
  );
  assert.equal(shop.pushed(), theirs);
  assert.deepEqual(shop.comments, [
    `_The review run failed before posting a review: the PR got new commits meanwhile, so it needs another review. The PR was left as it is. ${RUN_LOG}_`,
  ]);
});

test("a review without fixes is out of date too when the PR got new commits", async (t) => {
  const shop = aShopWithAPr(t);
  shop.someonePushes();
  const { end } = await published(shop);
  assert.deepEqual(
    end,
    failure("the PR got new commits during the review, so the review is out of date"),
  );
  assert.equal(shop.pull.draft, true);
});

test("a PR closed during the review gets nothing, not even a note", async (t) => {
  const shop = aShopWithAPr(t);
  fix(shop);
  shop.pull.state = "closed";
  const { end } = await published(shop, FIXED);
  assert.deepEqual(end, failure("the PR was closed during the review"));
  assert.deepEqual([shop.comments, shop.pushed()], [[], shop.head]);
});

test("a PR that can't be found any more gets nothing", async (t) => {
  const shop = aShopWithAPr(t);
  fix(shop);
  shop.repository.pulls.pop();
  const { end } = await published(shop, FIXED);
  assert.deepEqual(end, failure("the PR was closed during the review"));
  assert.deepEqual([shop.comments, shop.pushed()], [[], shop.head]);
});

test("a rewritten branch is never forced onto the PR", async (t) => {
  const shop = aShopWithAPr(t);
  shop.git("commit", "--quiet", "--amend", "--message", "rewritten");
  const { end } = await published(shop, FIXED);
  assert.match(end.detail, /^git failed: .*rejected.*; already published: nothing$/);
  assert.equal(shop.pushed(), shop.head);
});

test("a refused push publishes nothing", async (t) => {
  const shop = aShopWithAPr(t);
  fix(shop);
  shop.refusePushes();
  const { end } = await published(shop, FIXED);
  assert.match(end.detail, /^git failed: .*protected branch.*; already published: nothing$/);
  assert.equal(end.posted, false);
  assertUntouched(
    shop,
    "The review run failed before posting a review: git failed and nothing was published. The PR was left as it is.",
  );
});

test("a refused comment after a push says that the fixes are pushed", async (t) => {
  const shop = aShopWithAPr(t);
  const fixed = fix(shop);
  shop.refuse(/issues\/9\/comments .*Automated review/);
  const { end } = await published(shop, FIXED);
  assert.deepEqual(end, failure(`GitHub failed: ${REFUSED}; already published: the fixes`, true));
  assert.equal(shop.pushed(), fixed);
  assert.deepEqual(shop.comments, [
    `_The review's fixes are pushed, but posting the review failed, so the PR has no review. ${RUN_LOG}_`,
  ]);
  assert.equal(shop.pull.draft, true);
});

test("a note that can't be posted either doesn't hide why the review failed", async (t) => {
  const shop = aShopWithAPr(t);
  shop.refuse(/issues\/9\/comments/);
  const { end } = await published(shop);
  assert.deepEqual(end, failure(`GitHub failed: ${REFUSED}; already published: nothing`));
  assert.deepEqual(shop.comments, []);
});

const BY_HAND = `_The review is posted above, but setting the PR's label or draft/ready state failed, so check them by hand. ${RUN_LOG}_`;

for (const [what, request, refusal, change, answer, parts] of [
  [
    "label removal",
    /^DELETE .*labels/,
    REFUSED,
    { labels: ["review:changes-required"] },
    report(),
    "the review comment",
  ],
  ["label", /issues\/9\/labels/, REFUSED, {}, BLOCKED, "the review comment"],
  [
    "draft state",
    /graphql/,
    QUERY_REFUSED,
    { draft: false },
    BLOCKED,
    "the review comment, the label",
  ],
  ["ready state", /graphql/, QUERY_REFUSED, {}, report(), "the review comment"],
  [
    "ready state once the label is gone",
    /graphql/,
    QUERY_REFUSED,
    { labels: ["review:changes-required"] },
    report(),
    "the review comment, the label",
  ],
] as const) {
  test(`a refused ${what} says that the review is posted`, async (t) => {
    const labels = "labels" in change ? [...change.labels] : [];
    const shop = aShopWithAPr(t, { ...change, labels });
    shop.refuse(request);
    const { end } = await published(shop, answer);
    const detail = `GitHub failed: ${refusal}; already published: ${parts}`;
    assert.deepEqual(end, failure(detail, true));
    assert.equal(shop.comments.length, 2);
    assert.equal(shop.comments[1], BY_HAND);
  });
}

for (const folder of ["/Users/dev", HOME]) {
  test(`a reason that names a path in ${folder} is only printed`, async (t) => {
    const shop = aShopWithAPr(t);
    const error = `no room in ${folder}/tmp`;
    const { end, printed } = await published(shop, { result: "failed", error });
    assert.deepEqual(end, failure("the review failed: see the run log"));
    assert.deepEqual(printed, [`the agent failed: ${error}`]);
  });
}
