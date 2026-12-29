import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { runImplementStep } from "../../interface.ts";
import { HOME, TICKET, aShopWithATicket } from "./dsl.ts";
import type { Shop } from "./dsl.ts";
import { POST, implement } from "./run-dsl.ts";

const CLOUD_BRANCH = "agent/implement/issue-12";
const SECRETS = {
  GITHUB_TOKEN: "fake-secret-1",
  FACTORY_PAT: "fake-secret-2",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fake-secret-3",
  GITHUB_OUTPUT: "fake-secret-file-1",
  GITHUB_ENV: "fake-secret-file-2",
};
const WITH_LOGIN =
  /^-c credential\.helper= -c credential\.helper=!gh auth git-credential (fetch|push) /;

const SERVER_SIDE = /^(http-backend|receive-pack|upload-pack)\b|GIT_DIR/;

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

const dependenciesOf = ({ github, checkout }: Shop) => ({
  github: github.fetch,
  print() {},
  checkout,
  home: HOME,
});

const checkFrom = (shop: Shop, base = shop.base) =>
  runImplementStep({ kind: "check", base }, dependenciesOf(shop));

function publish(shop: Shop, head: string) {
  const summaryFile = join(shop.root, "summary.md");
  writeFileSync(summaryFile, "Polls once.");
  return runImplementStep(
    {
      kind: "publish",
      ticket: TICKET.number,
      repo: TICKET.repo,
      ticketTitle: "Poll once",
      head,
      summaryFile,
    },
    dependenciesOf(shop),
  );
}

function work(shop: Shop): string {
  shop.git("switch", "--quiet", "-c", CLOUD_BRANCH);
  return shop.commit(CLOUD_BRANCH, { "src/poll.py": "poll()\n" });
}

test("the check gives no credential to git, or to a program the agent planted", async (t) => {
  const shop = aShopWithATicket(t);
  work(shop);
  const seen = join(shop.root, "seen");
  const planted = join(shop.root, "planted");
  writeFileSync(planted, `#!/bin/sh\nenv > "${seen}"\n`, { mode: 0o755 });
  shop.git("config", "core.fsmonitor", planted);
  const git = spiedGit(t);
  Object.assign(process.env, SECRETS);
  git.start();
  assert.equal((await checkFrom(shop)).result, "done");
  assert.ok(existsSync(seen));
  assert.doesNotMatch(readFileSync(seen, "utf8"), /fake-(token|secret)/);
  assert.deepEqual(
    git.calls().filter(([, secrets]) => secrets.trim() !== ""),
    [],
  );
});

test("while it has the token, publishing starts git only to push", async (t) => {
  const shop = aShopWithATicket(t);
  const head = work(shop);
  const git = spiedGit(t);
  Object.assign(process.env, SECRETS);
  git.start();
  assert.equal((await publish(shop, head)).result, "done");
  const ours = git.calls().filter(([args]) => !SERVER_SIDE.test(args));
  assert.deepEqual(
    ours.map(([args]) => WITH_LOGIN.exec(args)?.[1]),
    ["push"],
  );
  assert.deepEqual(ours[0]?.[1].trim().split(" ").sort(), ["GH_TOKEN", "GITHUB_TOKEN"]);
  assert.doesNotMatch(ours[0]?.[0] ?? "", /fake-/);
});

test("the cloud's push logs in with the token through gh", async (t) => {
  const shop = aShopWithATicket(t);
  const head = work(shop);
  await shop.askForALogin();
  assert.equal((await publish(shop, head)).result, "done");
  assert.equal(shop.pushed(CLOUD_BRANCH), head);
});

test("a local run logs in for the fetch and the push, and no other git call sees a credential", async (t) => {
  const git = spiedGit(t);
  const { run } = await implement(t, {
    request: POST,
    async change(shop) {
      await shop.askForALogin();
      Object.assign(process.env, SECRETS);
      git.start();
    },
  });
  assert.equal(run.result, "pr-opened", JSON.stringify(run));
  const seeing = git
    .calls()
    .filter(([args, secrets]) => secrets.trim() !== "" && !SERVER_SIDE.test(args));
  assert.deepEqual(
    seeing.map(([args]) => WITH_LOGIN.exec(args)?.[1]),
    ["fetch", "push"],
  );
});

test("a planted replacement doesn't pass a commit that touches a protected path for a clean one", async (t) => {
  const shop = aShopWithATicket(t);
  const clean = work(shop);
  shop.git("reset", "--quiet", "--hard", shop.base);
  const touching = shop.commit(CLOUD_BRANCH, { ".github/x.yml": "x\n" });
  shop.git("replace", touching, clean);
  shop.git("reset", "--quiet", "--hard");
  const { result, outputs } = await checkFrom(shop);
  assert.equal(result, "failed");
  assert.match(String(outputs.detail), /^the agent left uncommitted changes .*\.github/);
});

const inGithub = (path: string): string =>
  readFileSync(new URL(`../../../.github/${path}`, import.meta.url), "utf8");

test("the cloud checks the agent's work in a step without the token, then publishes that commit", () => {
  const steps = inGithub("actions/implement-publish/action.yml").split("\n    - name: ");
  const check = steps.findIndex((step) => step.includes('cloud.ts" implement check'));
  const publishing = steps.findIndex((step) => step.includes('cloud.ts" implement publish'));
  assert.ok(check > 0 && check < publishing);
  for (const step of steps.slice(1, publishing)) {
    assert.doesNotMatch(step, /token\s*\}\}|GH_TOKEN|secrets\./);
  }
  assert.match(steps[publishing] ?? "", /HEAD: \$\{\{ steps\.check\.outputs\.head \}\}/);
});

test("only the step after the agent gets the pushing token, and the agent can't change its base", () => {
  const [job = ""] = inGithub("workflows/agent-implement.yml").split("\n  implement:").slice(1);
  const steps = job.split("\n      - ");
  const withToken = steps.filter((step) => step.includes("secrets.FACTORY_PAT"));
  assert.equal(withToken.length, 1);
  assert.match(withToken[0] ?? "", /actions\/implement-publish@v0/);
  assert.match(withToken[0] ?? "", /base: \$\{\{ steps\.branch\.outputs\.base \}\}/);
  assert.doesNotMatch(job, /GITHUB_ENV/);
});
