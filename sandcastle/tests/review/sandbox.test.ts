import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { aSandboxSetUpBy, lastUsedHoursAgo } from "../fakes/hub.ts";
import type { FakeHub } from "../fakes/hub.ts";
import { POST, review } from "./run-dsl.ts";

const preCommitCacheOf = (asked: { sandbox: { env: Record<string, string> } }[]): string =>
  asked[0]?.sandbox.env.PRE_COMMIT_HOME ?? "";

test("the agent gets the shared caches, the hub clone to read and the command that installs the brakes", async (t) => {
  const { shop, hub, asked } = await review(t);
  const factory = hub.factoryFolder;
  const cache = (name: string) => join(factory, name);
  const shared = (path: string) => ({ hostPath: path, sandboxPath: path, readonly: false });
  const pyproject = join(shop.checkout, "pyproject.toml");
  const [{ sandbox, skillsFolder } = { sandbox: undefined, skillsFolder: undefined }] = asked;
  assert.deepEqual(sandbox && { ...sandbox, setupCommand: typeof sandbox.setupCommand }, {
    env: {
      UV_PYTHON_INSTALL_DIR: cache("sandcastle-uv-python"),
      UV_CACHE_DIR: cache("sandcastle-uv-cache"),
      PRE_COMMIT_HOME: join(cache("sandcastle-precommit"), hub.commit),
      TMPDIR: cache("sandcastle-tmp"),
      TMPPREFIX: join(cache("sandcastle-tmp"), "zsh"),
      FACTORY_HUB_DIR: hub.folder,
    },
    mounts: [
      { hostPath: pyproject, sandboxPath: pyproject, readonly: true },
      shared(cache("sandcastle-uv-python")),
      shared(cache("sandcastle-uv-cache")),
      shared(join(cache("sandcastle-precommit"), hub.commit)),
      shared(cache("sandcastle-tmp")),
      { hostPath: hub.folder, sandboxPath: hub.folder, readonly: true },
    ],
    setupCommand: "string",
    hubCommit: hub.commit,
  });
  assert.equal(skillsFolder, hub.folder);
});

test("a checkout without a root pyproject.toml mounts none", async (t) => {
  const { asked } = await review(t, {
    change: (shop) => rmSync(join(shop.checkout, "pyproject.toml")),
  });
  const paths = asked[0]?.sandbox.mounts.map(({ hostPath }) => hostPath) ?? [];
  assert.ok(!paths.some((path) => path.endsWith("pyproject.toml")), paths.join());
});

for (const [what, hubChange, reason] of [
  ["has no v0", (hub) => hub.dropTag(), (url: string) => `the hub ${url} has no tag v0`],
  [
    "only has a branch named like its tag",
    (hub) => {
      hub.dropTag();
      hub.branch("refs/tags/v0");
    },
    (url: string) => `the hub ${url} has no tag v0`,
  ],
  [
    "only has a tag that ends like v0",
    (hub) => {
      hub.dropTag();
      hub.tag("old/v0");
    },
    (url: string) => `the hub ${url} has no tag v0`,
  ],
  [
    "can't be reached",
    (hub) => rmSync(hub.url, { recursive: true }),
    () => "the hub can't be reached: ",
  ],
] as const satisfies readonly (readonly [string, (hub: FakeHub) => void, unknown])[]) {
  test(`a run whose hub ${what} fails before the agent starts`, async (t) => {
    const { hub, run, asked, summary } = await review(t, { hubChange });
    const said = `can't prepare the sandbox: ${reason(hub.url)}`;
    assert.ok(run.result === "failed" && run.reason.startsWith(said), JSON.stringify(run));
    assert.equal(run.reason, run.reason.trim());
    assert.deepEqual(asked, []);
    assert.partialDeepStrictEqual(summary, { outcome: "failure" });
  });
}

test("without a v0 move the next run reuses the warm pre-commit cache", async (t) => {
  const first = await review(t);
  const cache = preCommitCacheOf(first.asked);
  writeFileSync(join(cache, "db.db"), "warm");
  const second = await review(t, { hub: first.hub });
  assert.equal(preCommitCacheOf(second.asked), cache);
  assert.ok(existsSync(join(cache, "db.db")));
});

test("after v0 moves the next run gets an empty pre-commit cache and leaves one used within 24 hours", async (t) => {
  const first = await review(t);
  const before = preCommitCacheOf(first.asked);
  writeFileSync(join(before, "db.db"), "in use");
  lastUsedHoursAgo(before, 23);
  const moved = first.hub.moveTag();
  const second = await review(t, { hub: first.hub });
  const after = preCommitCacheOf(second.asked);
  assert.equal(second.asked[0]?.sandbox.hubCommit, moved);
  assert.notEqual(after, before);
  assert.deepEqual(readdirSync(after), []);
  assert.ok(existsSync(join(before, "db.db")));
});

test("a run deletes a pre-commit cache unused for more than 24 hours", async (t) => {
  const first = await review(t);
  const before = preCommitCacheOf(first.asked);
  lastUsedHoursAgo(before, 25);
  first.hub.moveTag();
  await review(t, { hub: first.hub });
  assert.equal(existsSync(before), false);
});

test("a run starting on a warm pre-commit cache renews its 24 hours", async (t) => {
  const first = await review(t);
  const cache = preCommitCacheOf(first.asked);
  writeFileSync(join(cache, "db.db"), "warm");
  lastUsedHoursAgo(cache, 25);
  await review(t, { hub: first.hub });
  first.hub.moveTag();
  await review(t, { hub: first.hub });
  assert.ok(existsSync(join(cache, "db.db")));
});

test("a cache from before keying by hub commit is deleted once unused for more than 24 hours", async (t) => {
  const { hub } = await review(t, {
    hubChange(hub) {
      const root = join(hub.factoryFolder, "sandcastle-precommit");
      mkdirSync(join(root, "repoabc123"), { recursive: true });
      writeFileSync(join(root, "db.db"), "legacy");
      lastUsedHoursAgo(join(root, "repoabc123"), 25);
      lastUsedHoursAgo(join(root, "db.db"), 25);
    },
  });
  assert.deepEqual(readdirSync(join(hub.factoryFolder, "sandcastle-precommit")), [hub.commit]);
});

test("after the sandbox setup, the repo's pip config is used, a commit to a protected path is refused and any other reaches the brakes", async (t) => {
  const { shop, asked } = await review(t);
  const [{ sandbox } = { sandbox: undefined }] = asked;
  assert.ok(sandbox);
  const sandboxed = aSandboxSetUpBy(dirname(shop.checkout), sandbox.setupCommand, sandbox.env);
  assert.equal(sandboxed.setup.status, 0, sandboxed.setup.stderr);
  writeFileSync(join(sandboxed.repo, "app.py"), "x = 1\n");
  writeFileSync(join(sandboxed.repo, "CODING_STANDARDS.md"), "# rules\n");

  const refused = sandboxed.run("git add CODING_STANDARDS.md && git commit -m rules");
  const passed = sandboxed.run("git reset -q && git add app.py && git commit -m app");

  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /^ {2}- CODING_STANDARDS\.md$/m);
  assert.equal(passed.status, 0);
  assert.match(passed.stdout + passed.stderr, /the brakes ran/);
  const pip = join(realpathSync(sandboxed.repo), ".config", "pip", "pip.conf");
  assert.deepEqual(sandboxed.uvCalls(), [
    `sync --locked with ${pip}`,
    `run pre-commit install-hooks with ${pip}`,
    `run pre-commit run with ${pip}`,
  ]);
});

test("a post whose hub has no v0 leaves a note saying the sandbox could not be prepared", async (t) => {
  const { shop, asked } = await review(t, { request: POST, hubChange: (hub) => hub.dropTag() });
  assert.deepEqual(asked, []);
  assert.equal(shop.comments.length, 1);
  assert.match(
    shop.comments[0] ?? "",
    /failed before posting a review: the sandbox could not be prepared\./,
  );
});
