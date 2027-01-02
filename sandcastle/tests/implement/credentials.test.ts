import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { CLOUD_BRANCH, aShopWithWork, check, publish } from "./dsl.ts";
import { POST, implement } from "./run-dsl.ts";

const SECRETS = {
  GITHUB_TOKEN: "fake-secret-1",
  FACTORY_PAT: "fake-secret-2",
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fake-secret-3",
  GITHUB_OUTPUT: "fake-secret-file-1",
  GITHUB_ENV: "fake-secret-file-2",
  GH_TOKEN_SPARE_TOKEN: "fake-secret-4",
  FACTORY_GH_TOKEN: "fake-secret-5",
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

test("the check gives no credential to git, or to a program the agent planted", async (t) => {
  const shop = aShopWithWork(t);
  const seen = join(shop.root, "seen");
  const planted = join(shop.root, "planted");
  writeFileSync(planted, `#!/bin/sh\nenv > "${seen}"\n`, { mode: 0o755 });
  shop.git("config", "core.fsmonitor", planted);
  const git = spiedGit(t);
  Object.assign(process.env, SECRETS);
  git.start();
  assert.equal((await check(shop)).end.result, "done");
  assert.ok(existsSync(seen));
  assert.doesNotMatch(readFileSync(seen, "utf8"), /fake-(token|secret)/);
  assert.deepEqual(
    git.calls().filter(([, secrets]) => secrets.trim() !== ""),
    [],
  );
});

test("the check keeps, for git, what only looks like a later step's file", async (t) => {
  const shop = aShopWithWork(t);
  const git = spiedGit(t);
  const lookalikes = { MY_GITHUB_ENV: "fake-token-1", GITHUB_ENV_COPY: "fake-token-2" };
  t.after(() => {
    for (const name of Object.keys(lookalikes)) delete process.env[name];
  });
  Object.assign(process.env, lookalikes);
  git.start();
  assert.equal((await check(shop)).end.result, "done");
  assert.notDeepEqual(git.calls(), []);
  assert.deepEqual(
    git.calls().filter(([, seen]) => seen.trim() !== "GITHUB_ENV_COPY MY_GITHUB_ENV"),
    [],
  );
});

test("while it has the token, publishing starts git only to push", async (t) => {
  const shop = aShopWithWork(t);
  const git = spiedGit(t);
  Object.assign(process.env, SECRETS);
  git.start();
  assert.equal((await publish(shop)).end.result, "done");
  const ours = git.calls().filter(([args]) => !SERVER_SIDE.test(args));
  assert.deepEqual(
    ours.map(([args]) => WITH_LOGIN.exec(args)?.[1]),
    ["push"],
  );
  assert.deepEqual(ours[0]?.[1].trim().split(" ").sort(), ["GH_TOKEN", "GITHUB_TOKEN"]);
  assert.doesNotMatch(ours[0]?.[0] ?? "", /fake-/);
});

test("the cloud's push logs in with the token through gh", async (t) => {
  const shop = aShopWithWork(t);
  await shop.askForALogin();
  assert.equal((await publish(shop)).end.result, "done");
  assert.equal(shop.pushed(CLOUD_BRANCH), shop.head);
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
  const shop = aShopWithWork(t);
  shop.git("reset", "--quiet", "--hard", shop.base);
  const touching = shop.commit(CLOUD_BRANCH, { ".github/x.yml": "x\n" });
  shop.git("replace", touching, shop.head);
  shop.git("reset", "--quiet", "--hard");
  const { result, outputs } = (await check(shop)).end;
  assert.equal(result, "failed");
  assert.match(String(outputs.detail), /^the agent left uncommitted changes .*\.github/);
});

const inGithub = (path: string): string =>
  readFileSync(new URL(`../../../.github/${path}`, import.meta.url), "utf8");

test("the cloud checks the agent's work in a step without the token, then publishes that commit", () => {
  const steps = inGithub("actions/implement-publish/action.yml").split("\n    - name: ");
  const checking = steps.findIndex((step) => step.includes('cloud.ts" implement check'));
  const publishing = steps.findIndex((step) => step.includes('cloud.ts" implement publish'));
  assert.ok(checking > 0 && checking < publishing);
  for (const step of steps.slice(1, publishing)) {
    assert.doesNotMatch(step, /token\s*\}\}|GH_TOKEN|secrets\./);
  }
  assert.match(steps[checking] ?? "", /HEAD: \$\{\{ inputs\.head \}\}/);
  assert.match(steps[publishing] ?? "", /HEAD: \$\{\{ steps\.check\.outputs\.head \}\}/);
});

const jobsIn = (workflow: string): string[] =>
  (workflow.split("\njobs:\n")[1] ?? "").split(/\n(?= {2}[\w-]+:\n)/);

const AGENT_CODE = /pre-commit|uv sync|npm ci|run-agent@|load-shared-skills@|install-[\w-]+@/;

test("no job that runs the agent gets the pushing token", () => {
  const jobs = jobsIn(inGithub("workflows/agent-implement.yml"));
  const running = jobs.filter((job) => job.includes("actions/run-agent@v0"));
  assert.equal(running.length, 1);
  assert.doesNotMatch(running[0] ?? "", /FACTORY_PAT|GITHUB_ENV|issues: write|contents: write/);
  assert.match(running[0] ?? "", /actions\/hand-off-work@v0/);
});

test("the job that pushes takes the agent's work as data and runs none of its code", () => {
  const jobs = jobsIn(inGithub("workflows/agent-implement.yml"));
  const [publishing = "", ...others] = jobs.filter((job) => job.includes("implement-publish@v0"));
  assert.equal(others.length, 0);
  assert.match(publishing, /token: \$\{\{ secrets\.FACTORY_PAT \}\}/);
  assert.match(publishing, /persist-credentials: false/);
  assert.match(publishing, /actions\/receive-work@v0/);
  assert.match(publishing, /base: \$\{\{ steps\.work\.outputs\.base \}\}/);
  assert.match(publishing, /head: \$\{\{ steps\.work\.outputs\.head \}\}/);
  assert.doesNotMatch(publishing, AGENT_CODE);
  const fromAgentJob = [...publishing.matchAll(/needs\.implement\.outputs\.([\w-]+)/g)];
  assert.deepEqual(new Set(fromAgentJob.map(([, name]) => name)), new Set(["checked"]));
  assert.match(
    inGithub("actions/hand-off-work/action.yml"),
    /value: \$\{\{ steps\.check\.outcome \}\}/,
  );
});
