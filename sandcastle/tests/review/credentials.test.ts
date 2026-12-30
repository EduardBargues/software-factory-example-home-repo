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
  CLIENT_SECRET: "fake-secret-5",
  UV_INDEX_PASSWORD: "fake-secret-6",
  GITHUB_OUTPUT: "fake-secret-file-1",
  GITHUB_ENV: "fake-secret-file-2",
  GITHUB_PATH: "fake-secret-file-3",
  GITHUB_STATE: "fake-secret-file-4",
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
  assert.equal(
    (await checkReviewWork(review, { checkout: shop.checkout, fixes: "HEAD" })).result,
    "accepted",
  );
  assert.ok(existsSync(seen));
  assert.doesNotMatch(readFileSync(seen, "utf8"), /fake-(token|secret)/);
});

test("a planted replacement doesn't pass a commit that touches a protected path for a clean one", async (t) => {
  const shop = aShopWithAPr(t);
  const clean = shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  shop.git("reset", "--quiet", "--hard", shop.head);
  const touching = shop.commit(BRANCH, { ".github/x.yml": "x\n" });
  shop.git("replace", touching, clean);
  shop.git("reset", "--quiet", "--hard");
  const work = await checkReviewWork(
    { pr: PR, head: shop.head },
    { checkout: shop.checkout, fixes: "HEAD" },
  );
  assert.ok(work.result === "stopped");
  assert.match(work.reason, /^the agent left uncommitted changes in the checkout \(.*\.github/);
});

const inGithub = (path: string): string =>
  readFileSync(new URL(`../../../.github/${path}`, import.meta.url), "utf8");

test("the cloud checks the agent's work in a step without the token", () => {
  const steps = inGithub("actions/review-report/action.yml").split("\n    - name: ");
  const check = steps.findIndex((step) => step.includes('review-report-cli.ts" check'));
  const publish = steps.findIndex((step) => step.includes('review-report-cli.ts" publish'));
  assert.ok(check > 0 && check < publish);
  assert.doesNotMatch(steps[check] ?? "", /token\s*\}\}|GH_TOKEN|secrets\./);
  assert.match(steps[check] ?? "", /HEAD: \$\{\{ inputs\.head \}\}/);
  assert.match(steps[publish] ?? "", /WORK: \$\{\{ steps\.check\.outputs\.work \}\}/);
});

const jobsIn = (workflow: string): string[] =>
  (workflow.split("\njobs:\n")[1] ?? "").split(/\n(?= {2}[\w-]+:\n)/);

const AGENT_CODE = /pre-commit|uv sync|npm ci|run-agent@|load-shared-skills@|install-[\w-]+@/;

const jobsWith = (...texts: string[]): string[] =>
  jobsIn(inGithub("workflows/agent-review.yml")).filter((job) =>
    texts.every((text) => job.includes(text)),
  );

test("no job that runs the agent gets the pushing token", () => {
  const [running = "", ...others] = jobsWith("actions/run-agent@v0");
  assert.equal(others.length, 0);
  assert.doesNotMatch(running, /FACTORY_PAT|GITHUB_ENV|pull-requests: write|contents: write/);
  assert.match(running, /actions\/hand-off-work@v0/);
});

test("the PR is read with the token in a job that runs none of its code", () => {
  const [preparing = "", ...others] = jobsWith("pr: ${{ env.PR_NUMBER }}");
  assert.equal(others.length, 0);
  assert.match(preparing, /github-token: \$\{\{ secrets\.FACTORY_PAT \}\}/);
  assert.match(preparing, /persist-credentials: false/);
  assert.doesNotMatch(preparing, AGENT_CODE);
});

test("the job that pushes takes the agent's work as data and runs none of its code", () => {
  const [publishing = "", ...others] = jobsWith(
    "review-report@v0",
    "review: ${{ needs.prepare.outputs.review }}",
  );
  assert.equal(others.length, 0);
  assert.match(publishing, /github-token: \$\{\{ secrets\.FACTORY_PAT \}\}/);
  assert.match(publishing, /persist-credentials: false/);
  assert.match(publishing, /actions\/receive-work@v0/);
  assert.match(publishing, /head: \$\{\{ steps\.work\.outputs\.head \}\}/);
  assert.doesNotMatch(publishing, AGENT_CODE);
  const fromAgentJob = [...publishing.matchAll(/needs\.review\.outputs\.([\w-]+)/g)];
  assert.deepEqual(
    new Set(fromAgentJob.map(([, name]) => name)),
    new Set(["checked", "agent-outcome"]),
  );
});
