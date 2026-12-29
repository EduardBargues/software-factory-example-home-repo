import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { checkReviewWork } from "../../interface.ts";
import { BRANCH, FIX, PR, aShopWithAPr, prepared, published, report } from "./dsl.ts";
import { POST, TOKEN_IN_SHELL, review } from "./run-dsl.ts";

const SECRETS = {
  GITHUB_TOKEN: "fake-secret-1",
  FACTORY_PAT: "fake-secret-2",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fake-secret-3",
  ANTHROPIC_API_KEY: "fake-secret-4",
};
const FIXED = report({ fixed: [FIX] });
const WITH_LOGIN =
  /^-c credential\.helper= -c credential\.helper=!gh auth git-credential (fetch|push) /;

function spiedGit(t: TestContext): { start: () => void; calls: () => [string, string][] } {
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const bin = mkdtempSync(join(tmpdir(), "spied-git-"));
  t.after(() => rmSync(bin, { recursive: true }));
  const log = join(bin, "log");
  const seen = `env | grep -E 'fake-(token|secret)|shell-token' | cut -d= -f1 | sort | tr '\\n' ' '`;
  const script = `#!/bin/sh\nprintf '%s\\t%s\\n' "$*" "$(${seen})" >> "${log}"\nexec "${real}" "$@"\n`;
  writeFileSync(join(bin, "git"), script, { mode: 0o755 });
  return {
    start() {
      process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
    },
    calls: () =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split("\t") as [string, string]),
  };
}

function assertOnlyTheLoginSaw(calls: [string, string][], verbs: string[]): void {
  const seeing = calls.filter(([, secrets]) => secrets.trim() !== "");
  assert.ok(calls.length > seeing.length);
  assert.deepEqual([...new Set(seeing.map(([args]) => WITH_LOGIN.exec(args)?.[1]))], verbs);
  for (const [, secrets] of seeing) {
    assert.deepEqual(secrets.trim().split(" ").sort(), ["GH_TOKEN", "GITHUB_TOKEN"]);
  }
}

test("preparing gives the token to no git call but the fetch", async (t) => {
  const shop = aShopWithAPr(t);
  const git = spiedGit(t);
  Object.assign(process.env, SECRETS);
  git.start();
  assert.equal((await prepared(shop)).result, "prepared");
  assertOnlyTheLoginSaw(git.calls(), ["fetch"]);
});

test("checking and publishing give the token to no git call but the push", async (t) => {
  const shop = aShopWithAPr(t);
  shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  const git = spiedGit(t);
  Object.assign(process.env, SECRETS);
  git.start();
  assert.equal((await published(shop, FIXED)).end.detail, "fixed");
  const calls = git.calls();
  assert.ok(calls.some(([args]) => args.startsWith("log -m --format= --name-only")));
  assertOnlyTheLoginSaw(calls, ["push"]);
});

test("a local run gives the token to no git call but the fetches and the push", async (t) => {
  const git = spiedGit(t);
  const { run } = await review(t, {
    request: POST,
    shell: { ...TOKEN_IN_SHELL, GITHUB_TOKEN: "fake-secret-1", FACTORY_PAT: "fake-secret-2" },
    change: () => git.start(),
    agent: ({ shop, answer }) => {
      shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
      return answer(FIXED);
    },
  });
  assert.equal(run.result, "reviewed");
  assertOnlyTheLoginSaw(git.calls(), ["fetch", "push"]);
});

test("a git setting the agent planted runs in the checks without any credential", async (t) => {
  const shop = aShopWithAPr(t);
  const seen = join(shop.checkout, "..", "seen");
  const planted = join(shop.checkout, "..", "planted");
  writeFileSync(planted, `#!/bin/sh\nenv > "${seen}"\n`, { mode: 0o755 });
  shop.git("config", "core.fsmonitor", planted);
  Object.assign(process.env, SECRETS);
  const review = { pr: PR, head: shop.head };
  assert.equal((await checkReviewWork(review, shop)).result, "accepted");
  assert.ok(existsSync(seen));
  assert.doesNotMatch(readFileSync(seen, "utf8"), /fake-(token|secret)/);
});
