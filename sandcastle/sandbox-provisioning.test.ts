import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HUB_HOOKS_REF,
  SETUP_COMMAND,
  hubSkills,
  preCommitHomeFor,
  provisionSandbox,
  resolveHubRef,
  type Provisioning,
} from "./sandbox-provisioning.ts";

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-C",
      cwd,
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "tag.gpgsign=false",
      ...args,
    ],
    { encoding: "utf8" },
  ).trim();
}

function forgetCallersRepo(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith("GIT_")) delete process.env[name];
  }
}

function withScratch(fn: (dir: string) => void): void {
  forgetCallersRepo();
  const root = join(dirname(fileURLToPath(import.meta.url)), ".test-scratch");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "sandbox-provisioning-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function fakeHub(dir: string): string {
  const hub = join(dir, "hub");
  mkdirSync(hub);
  git(hub, "init", "-q");
  git(hub, "commit", "-q", "--allow-empty", "-m", "first");
  git(hub, "tag", HUB_HOOKS_REF);
  return hub;
}

function fakeEngine(dir: string, hub: string): string {
  const engine = join(dir, "cache");
  mkdirSync(engine);
  git(engine, "init", "-q");
  git(engine, "remote", "add", "origin", hub);
  return engine;
}

function moveTag(hub: string): void {
  git(hub, "commit", "-q", "--allow-empty", "-m", "next");
  git(hub, "tag", "-f", HUB_HOOKS_REF);
}

function withRuns(fn: (runs: { hub: string; startRun: () => Provisioning }) => void): void {
  withScratch((dir) => {
    const hub = fakeHub(dir);
    const engine = fakeEngine(dir, hub);
    fn({ hub, startRun: () => provisionSandbox(dir, engine, join(dir, "factory")) });
  });
}

function lastUsedHoursAgo(path: string, hours: number): void {
  const then = new Date(Date.now() - hours * 60 * 60 * 1000);
  utimesSync(path, then, then);
}

test("run from a commit hook, the tests leave the caller's repo alone", () => {
  withScratch((dir) => {
    const caller = join(dir, "caller");
    mkdirSync(caller);
    git(caller, "init", "-q");
    process.env.GIT_DIR = join(caller, ".git");
    withScratch((inner) => {
      moveTag(fakeHub(inner));
    });
    assert.equal(git(caller, "rev-list", "--all", "--count"), "0");
    assert.equal(git(caller, "tag"), "");
  });
});

test("the hub ref resolves to the commit the tag points at", () => {
  withScratch((dir) => {
    const hub = fakeHub(dir);
    assert.equal(resolveHubRef(hub, HUB_HOOKS_REF), git(hub, "rev-parse", "HEAD"));
  });
});

test("a missing tag is an error naming the hub and the tag", () => {
  withScratch((dir) => {
    const hub = fakeHub(dir);
    assert.throws(() => resolveHubRef(hub, "v9"), /has no tag v9/);
  });
});

test("a tag that only shares a suffix with the wanted one is not taken for it", () => {
  const lsRemote = () => "abc\trefs/tags/old/v0\n";
  assert.throws(() => resolveHubRef("hub", "v0", lsRemote), /has no tag v0/);
});

test("without a v0 move the next run reuses the warm pre-commit cache", () => {
  withRuns(({ startRun }) => {
    const first = startRun();
    writeFileSync(join(first.env.PRE_COMMIT_HOME!, "db.db"), "warm");

    const second = startRun();

    assert.equal(second.env.PRE_COMMIT_HOME, first.env.PRE_COMMIT_HOME);
    assert.ok(existsSync(join(second.env.PRE_COMMIT_HOME!, "db.db")));
  });
});

test("after v0 moves the next run gets an empty pre-commit cache and leaves one used within 24 hours", () => {
  withRuns(({ hub, startRun }) => {
    const before = startRun();
    writeFileSync(join(before.env.PRE_COMMIT_HOME!, "db.db"), "in use");
    lastUsedHoursAgo(before.env.PRE_COMMIT_HOME!, 23);

    moveTag(hub);
    const after = startRun();

    assert.notEqual(after.hubCommit, before.hubCommit);
    assert.equal(after.hubCommit, git(hub, "rev-parse", "HEAD"));
    assert.deepEqual(readdirSync(after.env.PRE_COMMIT_HOME!), []);
    assert.ok(existsSync(join(before.env.PRE_COMMIT_HOME!, "db.db")));
  });
});

test("a run deletes a pre-commit cache unused for more than 24 hours", () => {
  withRuns(({ hub, startRun }) => {
    const before = startRun();
    writeFileSync(join(before.env.PRE_COMMIT_HOME!, "db.db"), "stale");
    lastUsedHoursAgo(before.env.PRE_COMMIT_HOME!, 25);

    moveTag(hub);
    startRun();

    assert.equal(existsSync(before.env.PRE_COMMIT_HOME!), false);
  });
});

test("a run starting on a warm pre-commit cache renews its 24 hours", () => {
  withRuns(({ hub, startRun }) => {
    const first = startRun();
    writeFileSync(join(first.env.PRE_COMMIT_HOME!, "db.db"), "warm");
    lastUsedHoursAgo(first.env.PRE_COMMIT_HOME!, 25);

    startRun();
    moveTag(hub);
    startRun();

    assert.ok(existsSync(join(first.env.PRE_COMMIT_HOME!, "db.db")));
  });
});

test("a cache from before keying by hub commit is deleted once unused for more than 24 hours", () => {
  withScratch((dir) => {
    const root = join(dir, "sandcastle-precommit");
    mkdirSync(join(root, "repoabc123"), { recursive: true });
    writeFileSync(join(root, "db.db"), "legacy");
    lastUsedHoursAgo(join(root, "repoabc123"), 25);
    lastUsedHoursAgo(join(root, "db.db"), 25);

    preCommitHomeFor(root, "f00d");

    assert.deepEqual(readdirSync(root), ["f00d"]);
  });
});

test("the sandbox mounts its pre-commit cache read-write at the same path", () => {
  withScratch((dir) => {
    const hub = fakeHub(dir);
    const { env, mounts } = provisionSandbox(dir, fakeEngine(dir, hub), join(dir, "factory"));
    assert.ok(
      mounts.some(
        (m) => m.hostPath === env.PRE_COMMIT_HOME && m.sandboxPath === m.hostPath && !m.readonly,
      ),
    );
  });
});

test("hook installs in the sandbox use the repo's pip config", () => {
  assert.match(
    SETUP_COMMAND,
    /export PIP_CONFIG_FILE="\$TOP\/\.config\/pip\/pip\.conf" && uv sync/,
  );
  assert.match(
    SETUP_COMMAND,
    /'export PIP_CONFIG_FILE="\$\(git rev-parse --show-toplevel\)\/\.config\/pip\/pip\.conf"' 'exec uv run pre-commit run'/,
  );
});

test("the agent finds the hub's skills in the hub clone, mounted read-only", () => {
  const { mount, args } = hubSkills(join("/factory", "sandcastle", "v0", "sandcastle"));
  const hubRoot = join("/factory", "sandcastle", "v0");
  assert.deepEqual(mount, { hostPath: hubRoot, sandboxPath: hubRoot, readonly: true });
  assert.deepEqual(args, ["--add-dir", hubRoot]);
});

test("the sandbox setup installs the mutation run from the engine's own hub clone", () => {
  withScratch((dir) => {
    const engine = fakeEngine(dir, fakeHub(dir));
    const { env } = provisionSandbox(dir, engine, join(dir, "factory"));
    assert.equal(env.FACTORY_HUB_DIR, dir);
    const installer = /"\$FACTORY_HUB_DIR\/(\S+)"/.exec(SETUP_COMMAND)![1]!;
    accessSync(join(import.meta.dirname, "..", installer), constants.X_OK);
  });
});

test("after the sandbox setup, a commit to a protected path is refused and any other reaches the brakes", () => {
  withScratch((dir) => {
    const bin = join(dir, "bin");
    const home = join(dir, "home");
    const repo = join(dir, "repo");
    for (const d of [bin, home, repo]) mkdirSync(d);
    const uv = `#!/bin/sh
case "$*" in
  "sync --locked" | "run pre-commit install-hooks") ;;
  "run pre-commit run") echo "the brakes ran" ;;
  *) echo "unexpected: uv $*" >&2; exit 1 ;;
esac
`;
    writeFileSync(join(bin, "uv"), uv, { mode: 0o755 });
    git(repo, "init", "-q");
    git(repo, "commit", "-q", "--allow-empty", "-m", "first");
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: home,
      GIT_CONFIG_NOSYSTEM: "1",
      FACTORY_HUB_DIR: join(import.meta.dirname, ".."),
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.invalid",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.invalid",
    };
    const sandboxed = (command: string) =>
      spawnSync("bash", ["-c", command], { cwd: repo, env, encoding: "utf8" });
    assert.equal(sandboxed(SETUP_COMMAND).status, 0);
    writeFileSync(join(repo, "app.py"), "x = 1\n");
    writeFileSync(join(repo, "CODING_STANDARDS.md"), "# rules\n");

    const refused = sandboxed("git add CODING_STANDARDS.md && git commit -m rules");
    const passed = sandboxed("git reset -q && git add app.py && git commit -m app");

    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^ {2}- CODING_STANDARDS\.md$/m);
    assert.equal(passed.status, 0);
    assert.match(passed.stdout + passed.stderr, /the brakes ran/);
  });
});
